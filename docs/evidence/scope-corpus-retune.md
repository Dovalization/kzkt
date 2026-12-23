# The retune, deferred and then done — 2026-09-03

**Every model change that moves a number forces a scenario re-measure, and the scenarios have now
been retuned twice for the same reason.** This note holds what the NEXT model change would have
cost, so the tuning happens once against a settled model rather than after each step.

The mechanism for a slower write is built and landed (`d9134d7`). What is deferred is **declaring a
number on any component** — the field is additive, so with nothing declaring it the corpus is
exactly what it was.

## Why deferring is the right shape

`checkout.fan-out`'s cliff has moved twice already:

| when                                      | quiet to | comes apart |
| ----------------------------------------- | -------- | ----------- |
| as authored (`MILESTONE-4.5`)             | 4x       | 8x          |
| after the replication write charge        | 4x       | 6x          |
| with a 2x write duration on the SQL store | 2x       | 3x          |

Each move rewrote the scenario's measured note and between two and eight pinned assertions. Doing
that per model change is the cost this note exists to stop paying.

## What was measured, so the retune does not start cold

**`storage.sql` at `writeServiceTimeMs: { p50: 12, p99: 64 }`** — twice its read figure, which is
the conservative end of a commit-and-fsync and excludes the replica ack, since replication is
already charged as capacity.

Checkout at that number, ledger on two replicas:

```
1x  p99=117ms  err=0.06%  2/2   ledger  40%
2x  p99=120ms  err=0.06%  2/2   ledger  80%
3x  p99=545ms  err=18.8%  0/2   ledger 237%
```

**Adding replicas does not help, and the model is right about that.** From 2 to 5 replicas the
ledger moves from 40% to 39% at rest and 365% to 363% at 4x, because `writeCostMultiplier` is
`replicas / shardCount` — a replica adds capacity and write charge in equal measure. That is
`storage.sql`'s own headline caveat working as designed: _"Does NOT serve more writes when you add
replicas."_ A repair that adds machines to a write bottleneck was the wrong idea, and it was
proposed here before it was measured.

**What DOES move it is the workload mix.** Checkout declares `orders` at a 0.65 share against
`browse` at 0.35, so two thirds of its traffic is a write:

| write share | 1x       | 4x            | 6x            | 8x            |
| ----------- | -------- | ------------- | ------------- | ------------- |
| 65% (today) | 2/2, 40% | **0/2**, 365% | 0/2, 608%     | 0/2, 846%     |
| 35%         | 2/2, 22% | 2/2, 90%      | **0/2**, 277% | 0/2, 414%     |
| 20%         | 2/2, 14% | 2/2, 55%      | 2/2, 83%      | **0/2**, 185% |

**At 35% writes the scenario has exactly the shape it was authored with** — quiet at 4x, apart at
6x — with no change to any component or any replica count. And a checkout system where two thirds
of requests are order writes is not a traffic mix anybody has: browsing dominates real commerce by
an order of magnitude. So the likely retune is that **the workload was always the wrong number**,
and the write charge is what exposed it.

That is a scenario decision and a measured one, which is why it waits for the retune rather than
riding along with a solver change.

## What else is queued behind the same gate

- **`storage.search` and `storage.vector`** want a write cost that is CAPACITY-only. Elasticsearch
  acks a write into the translog and indexes asynchronously, so the latency does not move and the
  throughput does — and `writeServiceTimeMs` couples the two through one ratio. Needs a second
  field, not a number in this one.
- **`storage.nosql`** risks double-counting: a quorum write's latency largely IS the replication,
  which `writeCostMultiplier` already charges.
- **`storage.object`**'s asymmetry is a rate (3,500 writes against 5,500 reads per prefix) rather
  than a duration, and is arguably already inside `rpsPerReplica`.
- **Per-segment cost within a kind** — an analytics query against a user read, both `kind: read` —
  is the larger half and unreachable today. It needs a per-design override keyed on segment id.

## The rule this note is proposing

**Land model mechanisms whenever they are ready; land the numbers that move the corpus in one pass.**
A mechanism that declares nothing is additive by construction and provably so — the write-time field
ships with a test asserting a solve is byte-identical with it absent. A number is never additive,
and batching them means the scenarios are measured once against a model that has stopped moving.

## What landed — 2026-09-03, later the same day

The pass, in the order it was measured, each step diffed over every settled figure of the
registry corpus (6,762 before the first declared write time; 6,783 after, the difference being
the `writeSlowdown` term the ledger's derivation gained).

**1. The drain's other half, audit item 19 — byte-identical.** The drain read
`queueDepth ÷ rpsPerReplica` as though every queued request were a read. The figure the audit
row carried, 397ms → 767ms on checkout's headline p50 at 8×, was reproduced exactly first — 46
figures — and it is the REPLICATION multiplier applied to a per-machine wall clock, which doubles
the plateau of a store that had declared no write time at all. That is the reading item 7 rules
out: a queue is per replica, so the copies say how full the fleet is and nothing about how fast
one machine works through its own backlog. What landed is `queuedServiceRatio` — the write's
DURATION, weighted by the share of one machine's queue that is writes, and that share weighted by
copies because replication changes which requests a machine holds (every write, and its 1/N of the
reads). With no write time declared the ratio is 1 at any replica count, so nothing moved.

Reading the second reader of the drain found it had drifted twice. `design/fix.ts` replayed
`queueDepth × replicas ÷ effectiveRps` — the fleet-sized queue over the reachable rate that the
walk gave up in `93321ad` — and charged a candidate with `writeCostMultiplier` alone, so a fix
on a store with a declared write time would have searched for a replica count the board
disagreed with. Both read the walk's functions now.

**2. `storage.sql` at `writeServiceTimeMs: { p50: 12, p99: 64 }` — 274 figures, and a defect.**
Checkout on the 65% mix, as the table above predicted: quiet to 2× (ledger 79.6%), apart at 2.5×
(162%, p99 910ms, 8.1% errors). The ledger's plateau at a full queue is 249ms rather than 128,
which is item 1 doing its job on a queue that is almost entirely commits.

And `feed.read-path`'s `authors` — a `storage.sql` whose one inbound edge carries reads only —
reported 64ms of service where it had reported 32. The walk answers every (node, segment) pair,
and has to, because a retry path or a cycle seed may need a segment nothing currently flows
through; `NodeState.latencyMs` took the maximum over all of them. Every segment saw one service
time at a node until this field existed, so the maximum could not tell them apart and 2,014 tests
passed over it. The headline and its split read the segments that arrive now; a node nothing
reaches keeps every segment so an idle card still shows a service time. Eighteen figures, all that
node, no grade.

**3. Checkout at 35% orders — 700 figures, and the authored shape.**

| rung | p50 | p99 | errors | ledger |            |
| ---- | --: | --: | -----: | ------ | ---------- |
| 1×   |  26 | 117 |  0.07% | 22.5%  | 2/2        |
| 2×   |  26 | 117 |  0.07% | 44.9%  | 2/2        |
| 4×   |  29 | 130 |  0.07% | 89.86% | 2/2, quiet |
| 4.5× | 299 | 889 |   7.4% | 161.4% | 0/2        |
| 6×   | 560 | 910 |  17.4% | 277.4% | 0/2        |
| 8×   | 767 | 917 |  68.1% | 414.1% | 0/2        |

**The 4× rung sits a tenth of a point under the ledger's shed threshold**, and sheds from 4.1×.
That is recorded rather than tuned away: the figure is arithmetic on declared rates — orders
times two copies times two the duration, plus the cache's misses, over two replicas' capacity —
with no retry and no fit in it at that rung, so it does not drift the way a fitted quantile does.
30% would put the cliff between 4.5× and 5× with a twelve-point margin and 12% errors at 6×; 35%
is the number this note measured and the shape the scenario was authored with, and on the
nine-rung ladder the two read identically. A reader who drags the slider past 4× sees the ledger's
gauge at its tick first, which is the trap the brief describes.

**Grades, net: none moved.** The write time alone fails checkout's 4× rung on the old mix; the
mix restores it. Feed, ingest and collab are identical at every rung throughout. Every pinned
assertion in `tests/scenario/scenario-solve.test.ts` survived the pair with one edit, the split.

**What the pass cost outside the solver.** Six pins in `tests/simulation/solve.test.ts` were built on the
registry's `storage.sql` and now carry its 2× — a write-only workload charges 2 rather than 1 at
every replica count, the same property at a new level — and the one below-threshold fixture moved
from 3,400 to 1,700 rps to stay under its primary's shed line. The golden design file for
checkout, the scenario log's resting p99 (89ms → 117ms), and the receipts comment on the
starter's mailer, whose "two would queue at rest" was true at 780 receipts a second and is not at 420.

## Still queued

The four items above the rule are unchanged — `storage.search` and `storage.vector` want a
capacity-only write cost, which is a second field; `storage.nosql` risks counting its quorum twice;
`storage.object`'s asymmetry is a rate; per-segment cost within a kind needs a per-design override.
Two smaller things this pass declined to touch: the mailer stays at three replicas where two would
now do, because the retune moved the workload and not the fleet; and the 0.140% the payments
variant was measured at dates from the old mix and was not re-measured — an app server's 0.05% on
every request still puts it over a 0.1% budget from a 0.068% rest.
