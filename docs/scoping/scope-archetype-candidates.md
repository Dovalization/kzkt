# What their component registry has that ours cannot say — 2026-09-02

**A read of another project's 33 node kinds against our seven archetypes**, to find what is worth
taking. `scope-competitor-engine.md` describes their mechanisms; this decides which of them we
could express, which would need a field, and which would need an eighth archetype.

## The frame

Invariant 9: _"Component behaviour is archetype-driven. Contributors set numbers; they never write
behaviour. Adding an eighth archetype is an engine change and should be rare."_ So the question is
never "is this component interesting" — it is **which of the four things it needs**:

1. **Nothing** — a contributor sets numbers on an existing archetype and the component exists.
2. **A capacity or edge field** — one term in the solver, no new behaviour. Cheap.
3. **An eighth archetype** — new behaviour in the engine. Expensive by design.
4. **A new output dimension** — the model does not measure the thing at all. Expensive, and not an
   archetype question.

Their engine has no equivalent constraint: 33 kinds each carry hand-written machinery, which is why
they can ship `vectordb` and `coldstorage` as distinct components and we would ship both as
`datastore` with different numbers. Neither approach is wrong; ours is the one that keeps the
registry data-only, and that is the constraint this note works inside.

---

## 1. Already expressible — no work at all

Roughly two thirds of their registry is numbers on an archetype we already have.

| Their kind                           | Ours                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `shard`, hot-key routing             | `datastore` + `sharding.keySkew` — already the same model                                             |
| `replica` read/write capacity split  | `writeCostMultiplier` in `design-index.ts` — already charged                                          |
| `pubsub`                             | `stream` — "fans one message out to N consumers"                                                      |
| `websocket`                          | `compute.realtime` + `concurrency`, and `rateFromConcurrency` exists for exactly this                 |
| `autoscaler`                         | `Node.autoscale`                                                                                      |
| `ratelimiter`, `apigateway`          | `proxy` + `shedAbove`                                                                                 |
| `breaker`                            | `Edge.circuitBreaker.openFraction`                                                                    |
| `edgecompute`                        | `cache` + `hitRate` — `edgeShare` **is** a hit rate                                                   |
| `sidecar`                            | a `proxy` node per hop, which is how they model it too                                                |
| `retryqueue`                         | `queue` + `Edge.retry`                                                                                |
| `transcoder`                         | `service` with a long `serviceTimeMs` + `Edge.fanout`                                                 |
| `graphdb`, `vectordb`, `coldstorage` | `datastore` with different numbers — their cost formulas resolve to a service time a contributor sets |
| `objectstore`                        | `datastore` + `queueDepth: 0`                                                                         |
| `writebehind`                        | `Edge.awaited` / async semantics                                                                      |

`graphdb` is the clearest case for our approach over theirs: they hard-code out-degree at 3 and
expose a depth slider, which is a formula wearing a component's clothes. A contributor of ours sets
the resulting service time and the arithmetic is theirs to justify.

---

## 2. Worth a field, not an archetype — ranked

### 2.1 Per-segment service time — the best value in this list

**`serviceTimeMs` is one `{p50, p99}` per component.** A write, a range query and a point read all
cost the same. That is wrong for most stores, and our own solver already says so —
`design-index.ts:184`, on the autoscaler, concedes _"it cannot see that a write costs more than a
read any more than it can see a hot partition."_

Three of their kinds exist only to say this: `timeseriesdb` (cheap appends, a `rangeQueryMs`
surcharge — _"a few percent of range queries can dominate the whole store"_), `searchindex` (writes
pay an indexing surcharge), `db` (reads and writes classified on admission).

**The machinery already exists.** `bySegment` is the primitive `Edge.fanout`, `Edge.timeoutMs`,
`Edge.retry` and `Edge.share` are all built on, and our load already propagates as a per-segment
vector by invariant 2. Making `serviceTimeMs` `bySegment` is the same shape at the other end of the
edge.

What it buys: `cache.on-write-path`'s sibling rules become possible, the two-class store stops being
inexpressible, and the registry can state the one fact about a time-series database that matters.
What it costs: the latency walk currently reduces one service time per node; it would reduce a
vector, and `mergeBySegment`'s existing collapse rules apply. Nothing about the fixed point changes.

**Note the direction of the existing charge.** `writeCostMultiplier` charges a write more
**capacity** because it hits every replica. This is the other axis — a write taking more **time** —
and the two are independent.

### 2.2 Write lock contention on a datastore

Their `db` adds `lockMs × writersInFlight` to a write **at service start**, so write latency grows
with write CONCURRENCY rather than with load, and — because the lock is a property of the data
rather than the fleet — **adding replicas does not help it.** Their stated payoff is that watching
`lockWaitMs` hold still while a scale-up halves read latency makes the case for read replicas and
sharding on its own.

Closed form is direct: write concurrency is `writeRps × p50 / 1000` by Little's Law, both already in
hand, so the added delay is `lockMs × that` and it feeds the existing fixed point like any other
service-time term.

We ship `storage.sql` and both repair paths — read replicas and sharding — already exist in the
registry. This is the term that makes choosing between them a measurement rather than a preference.
Depends on 2.1, since the charge applies to the write segment alone.

### 2.3 Bounded concurrency on an edge

Their `bulkhead` caps outstanding calls to one dependency, so _"the pool fills within one round trip
and the excess fails fast here, instead of queueing behind a sick service."_

We have `concurrency` on a **node** (how many requests it will admit) and nothing on an **edge**.
So the one resilience pattern that actually stops a cascade — bounding what a caller will have in
flight to a sick dependency — cannot be drawn. `Edge.timeoutMs` is the closest thing we have and it
bounds a single call's duration, not the caller's exposure.

Cheap: an `Edge.maxInFlight` compared against the same Little's Law concurrency the node side
already computes, shedding the excess at the caller. It also gives `breaker.would-be-tripping` a
sibling rule with an actual repair.

### 2.4 Partition count on a stream

_"Partition count, not consumer count, is the parallelism ceiling; that is the single most
misunderstood fact about Kafka and it falls straight out of this model."_

Our `stream` archetype has no partition field, so adding consumers scales indefinitely. A
`partitions` capacity field capping the effective consumer parallelism is one `min()`, and it
converts a common and expensive misconception into something the board can show. `stream.log` is
already in the registry and already in `ingest.write-path`'s widening plan.

---

## 3. Worth an eighth archetype — one candidate

### `serverless`

**Not expressible today by any combination of numbers**, which is the bar invariant 9 sets. Service
time is bimodal — warm invocations pay `serviceTimeMs`, cold ones pay `coldStartMs` on top — and the
**mix depends on the arrival rate**, because the warm pool is sized by traffic. No fixed
`serviceTimeMs` can state that: the same function is fast under steady load and slow under bursty
load, and a `p99` chosen for one is wrong for the other.

Their model: a warm pool with LIFO reuse and a `keepWarmMs` reclaim, so _"the warm pool shrinks to
fit steady traffic and gets caught flat by a burst"_, and an idle function's first request is slow.

Closed form is tractable and stays inside our model's shape. Warm-pool occupancy is Little's Law on
the arrival rate; the cold fraction is the share of arrivals finding no warm instance, which for
Poisson arrivals against a pool sized by the same rate has a closed form. It would be a service-time
distribution that is a function of load — new, but the fixed point already iterates on load.

**Why it earns the exception.** It is a deployment model in every modern stack, our registry cannot
express it at all, and its whole behaviour is the interaction between load and latency that this
product exists to show. It is also the one place their engine models something ours structurally
cannot, where the gap is not "we chose a closed form" — it is that we have no field for it.

**The honest counter**, and it should be argued before this is built: a contributor could ship
`compute.serverless` as a `service` with a pessimistic `p99` and be roughly right for a steady
workload, which is most workloads. The archetype earns its place only if the bursty case is one we
intend to teach — and `docs/DESIGN.md`'s wedge is teams that run something, where a cold-start cliff
is a real and expensive surprise.

---

## 4. Declined, with reasons

**Staleness — replication lag and index lag.** Their `replica` keeps `visibleAt[key]` and a read
before that deadline is a stale read; their `searchindex` makes a write unsearchable for
`indexLagMs`. **This is not an archetype question.** Our model measures rate, latency, error and
cost; it has no notion of correctness or visibility, so there is nowhere to put the answer. It is a
new output dimension and deserves its own scoping pass rather than being smuggled in as a field.
Worth wanting: "is this read allowed to be stale" is a real design question and nothing on our board
asks it.

**`cron` — periodic batch load.** Needs a clock, and `solve()` has none by invariant 1. Our existing
answer is an absolute-rate segment (`rate: { rps: N }`), already proposed as the fourth scenario's
fallback subject in the starters plan. A steady-state model can say "a batch shares this path"; it
cannot say "every night at 02:00", and it should not pretend to.

**`region` failover.** Same reason — the interesting part is a transition, and a settled state has
none.

**`loadshedder` priority classes.** Expressible in principle, since segments could carry a priority
and shedding could respect it. Declined for now on value: `shedAbove` already states when a
component sheds, and nothing in the corpus wants to say which segment gets dropped first. Re-ask if
a scenario needs it.

**Their per-kind cost formulas** (`vectordb`'s recall hyperbola, `graphdb`'s depth exponent,
`objectstore`'s prefix ceilings). These are arithmetic a contributor should do once and record as a
number with a `provenance`, not behaviour the engine should own. Taking them would be the exact
drift invariant 9 exists to prevent.

---

## 5. If any of this is built

The ranking by value over cost is **2.1, then 2.2, then 2.3, then 2.4, then the archetype.** 2.1 is
first for a reason beyond its own worth: 2.2 depends on it, it uses a primitive that already exists,
and it closes a gap our own solver documents against itself.

Every item here moves solver numbers, so each one is a sign-off gate before it lands, and each needs
its error re-measured across the registry the way `docs/MODEL.md` §2 records the congestion factor's.
