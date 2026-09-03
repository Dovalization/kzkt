# The retune, deferred — 2026-09-03

**Every model change that moves a number forces a scenario re-measure, and the scenarios have now
been retuned twice for the same reason.** This note holds what the NEXT model change would have
cost, so the tuning happens once against a settled model rather than after each step.

The mechanism for a slower write is built and landed (`724dc9a`). What is deferred is **declaring a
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
