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
intend to teach — and `docs/evidence/design-doc.md`'s wedge is teams that run something, where a cold-start cliff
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
its error re-measured across the registry the way `docs/reference/MODEL.md` §2 records the congestion factor's.

---

## 6. The registries, side by side

Added after the first pass answered the wrong question. §1–§5 ask what the **engine** needs; this
asks what the **registry** has, which is the cheaper and more urgent question — a component is a
~110-line YAML, `category` and `icon` are open strings, and nothing else is touched.

Their defaults are `capacity` (slots per instance) / `serviceMs` / `serviceCv` / `queueLimit`; ours
are `rpsPerReplica` / `serviceTimeMs.p50` / `p99` / `concurrency`. The two parameterisations are
inverses (`scope-competitor-engine.md` §2.1), so the columns are not directly comparable and are
here to show what each registry chose to say, not to be divided by one another.

### 6.1 Both have it — 13

| Component        | Theirs (cap / ms / cv / queue)    | Ours (rps / p50-p99 / conc)                  |
| ---------------- | --------------------------------- | -------------------------------------------- |
| client           | 1 / 0 / 0 / 0                     | `traffic.client` — no capacity               |
| load balancer    | 256 / 0.5 / 0.2 / 1024            | `net.load_balancer` 50k / 2-8 / 8192         |
| API gateway      | 64 / 2 / 0.3 / 256                | `net.api_gateway` 15k / 6-20 / 4096          |
| app server       | 8 / 25 / 0.6 / 64                 | `compute.app_server` 3k / 12-45 / 128        |
| worker           | 4 / 25 / 0.6 / 0                  | `compute.worker` 500 / 50-220 / 64           |
| websocket        | 400 / 5 / 0.4 / 0                 | `compute.realtime` derived / 900k hold / 50k |
| cache            | 32 / 3 / 0.4 / 256                | `cache.redis` 50k / 1-4 / 4096               |
| CDN              | 256 / 2 / 0.3 / 2048              | `cache.cdn` 200k / 1-6 / 16384               |
| relational store | `db` 6 / 30 / 0.7 / 32            | `storage.sql` 4k / 6-32 / 128                |
| search index     | 12 / 8 / 0.5 / 128                | `storage.search` 2k / 15-90 / 128            |
| vector store     | 16 / 0.5 / 0.4 / 128              | `storage.vector` 1.5k / 10-60 / 64           |
| queue            | 1 / 1 / 0.2 / 5000                | `queue.broker` 30k / 3-15 / 4096             |
| log / stream     | `streambroker` 1 / 1 / 0.2 / 2000 | `stream.log` 40k / 4-18 / 8192               |

### 6.2 Ours only — 2

| Component          | Note                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage.keyvalue` | A durable KV store distinct from the cache running the same engine. They have no counterpart — their `cache` is the only in-memory kind.                                      |
| `storage.nosql`    | **They do not distinguish SQL from NoSQL at all** — one `db` kind covers both. We ship the pair, at 4k/6-32 and 12k/3-18, and the difference is a real one a design turns on. |

### 6.3 Theirs only, and we should have it — 7

| Theirs         | Their defaults             | Our archetype | Verdict                                                                                                                                                                                                                                    |
| -------------- | -------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `objectstore`  | 64 / 90ms / 0.4 / 1024     | `datastore`   | **Author it.** The glaring absence — S3 is in almost every real architecture and we cannot draw it. High latency, effectively unbounded capacity, `queueDepth: 0` (it returns SlowDown rather than queueing).                              |
| `pubsub`       | 1 / 0.5ms / 0.2 / 0        | `stream`      | **Author it.** Our `stream` archetype is defined as "fans one message out to N consumers", which IS pub/sub — and `stream.log` is the wrong sole occupant. A topic has no retention, no cursor, at-most-once; the lesson is amplification. |
| `coldstorage`  | 24 / **2800ms** / 0.3 / 64 | `datastore`   | **Author it.** Seconds of latency, a slot quota, no queue. "Fine behind a queue, hopeless for anything a user waits on" is a mistake we cannot currently stage.                                                                            |
| `sidecar`      | 32 / 2ms / 0.2 / 64        | `proxy`       | **Author it.** One per hop; the lesson is that a mesh is never free — five hops is five taxes.                                                                                                                                             |
| `timeseriesdb` | 16 / 1.5ms / 0.4 / 1024    | `datastore`   | **Blocked on §2.1.** Its whole identity is two-class cost — cheap appends, expensive range queries. Authoring it before per-segment service time exists would give both the same number and lose the point.                                |
| `graphdb`      | 8 / 6ms / 0.5 / 64         | `datastore`   | Marginal — a datastore with a bigger service time. Their depth exponent is arithmetic a contributor should do once, not behaviour.                                                                                                         |
| `lambda`       | 1 / 25ms / 0.5 / 0         | **none**      | Needs the eighth archetype (§3). Bimodal service time whose mix depends on arrival rate.                                                                                                                                                   |

### 6.4 Theirs only, because we say it as a field — 9

This is where the "33 versus 15" comparison misleads. **Nine of their kinds are policy drawn as a
node**, and eight of those ship `serviceMs: 0, capacity: 1` — they are not servers at all.

| Theirs        | Where it lives for us                             | Level                        | User-settable?                 |
| ------------- | ------------------------------------------------- | ---------------------------- | ------------------------------ |
| `breaker`     | `Edge.circuitBreaker.openFraction`                | edge field                   | yes                            |
| `autoscaler`  | `Node.autoscale`                                  | node field                   | yes                            |
| `replica`     | `Node.replicas`, charged by `writeCostMultiplier` | node field                   | yes                            |
| `shard`       | `sharding.shardCount` / `keySkew`                 | capacity, exposed as a param | yes, on the six that expose it |
| `writebehind` | `Edge.awaited` with `mode: async`                 | edge field                   | yes                            |
| `retryqueue`  | `queue.broker` node **plus** `Edge.retry`         | component and field          | yes                            |
| `ratelimiter` | `shedAbove`                                       | capacity, **registry-fixed** | **no**                         |
| `loadshedder` | `shedAbove`                                       | capacity, **registry-fixed** | **no**                         |
| `bulkhead`    | **nothing** — §2.3                                | —                            | **no**                         |

**Two of those nine are not a field a user can reach.** `shedAbove` appears in no component's
`params`, so it has no `affects` target anywhere in the registry — the whole set is
`serviceTimeP50Ms`, `serviceTimeP99Ms`, `concurrency`, `hitRate`, `shardCount`, `keySkew` and
`queueDepth`. A component's shedding threshold is whatever its registry author chose, and **a user
cannot place, tune or reason about admission control at all.** Calling that "we say it as a field"
was too generous: for rate limiting and load shedding we do not say it, and the honest count of
things they express here and we cannot is **three, not one**.

Worth stating in the other direction, because it is the same invisibility from the other side.
**We carry policy they have no node for**: `Edge.fallback` (`stale_cache`, `default_value`, `shed`),
a per-segment `Edge.timeoutMs` where theirs is per node, `Edge.retry.budget` which they have no
counterpart for at all, and `Edge.networkMs` — where their `bandwidthRps` and `lossRate` are
declared and inert. The expressiveness is ours; the legibility is theirs.

Neither shape is wrong. Theirs is more legible on a canvas — a breaker is a thing you can see and
point at. Ours keeps the node count down and puts the policy on the thing it modifies, which is
where it actually lives. `docs/evidence/design-doc.md`'s "advisory must not nag" argues our way; their board
argues theirs.

### 6.5 Theirs only, declined — 4

`cron` and `region` need a clock (§4). `transcoder` and `edgecompute` are `compute.worker` and
`cache.cdn` with different numbers, and clear nobody's bar for a distinct component.

### 6.6 What the count actually says

33 versus 15 reads as a rout and is not. Decomposed: **13 shared, 2 ours alone, 7 they have that we
should, 9 that we express as fields, and 4 declined.** The real deficit is **seven components, of
which six are a YAML file each and one needs an archetype** — and the single most valuable of them,
object storage, is absent from this repository entirely: it appears in no component, no scenario,
no roadmap entry and no design document.

---

## 7. A fifth field candidate: what a component says on its face

Found while comparing card faces, and it belongs here because it is the same shape of gap as §2 —
an expressiveness limit with the machinery already built.

**Our node face is keyed on the archetype.** `node-figures.ts` holds
`FIGURES: Record<Archetype, Figure[]>`, so all five datastores draw the same three figures: usage,
p99 and skew. `bodyRows` picks from it and drops any figure that resolves to `undefined`.

**Theirs is keyed on the kind.** `readoutFor(kind, stats, cfg, backlog)` in `Canvas.tsx` is an
exhaustive switch over all 33 kinds with a `never` check after it, returning a primary value, two
secondaries, plus `load`, `health`, `spark` and a `losing` flag. Search leads with **stale**, graph
and vector with **query cost**, cold storage with **restore time**, a rate limiter with **refused**,
a shard with **hot** against **cold**.

Three of their rules are worth taking whole:

- **Never show a number that is structurally always zero for this kind.** The failure that taught
  them is in the comment: a generic fallback made _"the autoscaler read '0% util, 0ms p99, 0 queue'
  forever and look broken"_, and the same all-zero triple printed on the cron, the region, the rate
  limiter and the breaker.
- **A word is a legitimate value** — "open", "warming", "dark" — when the word is the truth. Every
  figure we draw is a number, which is why a policy or a control-plane component would be
  unreadable on our face today.
- **The meter and the health must be driven by what means trouble for THIS kind**, never a
  utilisation that is hardwired to zero.

And one specific choice worth copying outright: their client's headline is what it **sent**, not its
throughput, because throughput counts successes — _"during a total collapse it is genuinely 0 and
the node read '0/s rps, 100% err', which looks like a client that has stopped generating load rather
than one whose every request is dying."_ Our `client` archetype draws p99 alone, which has the same
shape of problem.

**What this would cost us is small, and it is not an engine change.** `FIGURES` becomes a lookup on
component id that falls back to the archetype, so nothing in the registry has to change for the
fourteen components happy with their archetype's set, and `storage.search` can lead with a staleness
figure the day one exists. It is a `board/` change, not a `packages/kzkt/` one — the face is not the
solver.

**It does depend on §2.1 and on the declined staleness item.** A search index leading with _stale_
needs a staleness output to read; a time-series store leading with _append_ against _range_ needs
per-segment rates the face can ask for. So the honest ordering is that the readout table is worth
having anyway for the components we ship today, and it gets better exactly as those two land.
