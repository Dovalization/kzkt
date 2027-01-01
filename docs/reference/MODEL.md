# The simulation model

**Canonical for what the solver models, and why.** It defers to `docs/reference/SCHEMA.md` for what a
design can say, and to `docs/reference/GLOSSARY.md` for the name of each domain term.

**How accurate is it?** No real system was available to measure against. Each error in this
document is the difference from an exact formula or from an event simulation of our own. §9 and
§10 describe the one in the repository. Where a figure comes from a second one, the text says so.
The table of §10.2 gives the known error of the main figures. §8 lists the known defects, and some
of their errors have no row in that table.

Every choice below names its reason and where the evidence lives, so that a number on the board can
be traced to a decision rather than to a line that happened to compile. Where a choice is known to be wrong, it says so and points at
`docs/evidence/scope-simulation-audit.md`, which is the record of the audit that found it.

Where the code and the glossary use different names, the glossary gives the step of Phase 61 that
changes the code.

The rule this document serves is the one in `CLAUDE.md`: **do not let the UI imply more than
the model says.** A reader who cannot find a number's derivation here should treat the number
as unexplained, and that is a defect in this file rather than in the reader.

Change this document in the commit that changes a choice. A model document that is late is worse
than no document.

---

## 0. What a solve is

`solve(input, { components })` is pure: same input, same output, no clock, no RNG, no
registry lookup of its own (invariant 1). In order:

0. **Bound the input** — `input-bounds.ts` _(2026-12-09)_. A value that is not a finite number
   falls back to its default. Fan-out is held between 0 and 1,000,000. Attempts are held between 1
   and 50, as a whole number. Replicas, share and network time are held at 0 or more. An open
   fraction is held between 0 and 1. A param that sets threads is held at or below the widest
   concurrency slider of any component, 500,000 today. The pool model takes one step for each
   thread, so the bound is for the time of a solve. A wider value is not wrong, and a measured one
   above the bound gets the issue. `EDGE_BOUNDS` in `design/edge-bounds.ts` is the table the
   inspector also clamps to.
   Each value that the solve reads differently gives the issue `solve.value-out-of-range`, with
   the value given and the value used. A design with no such value is not changed.
   `tests/simulation/out-of-range-values.test.ts` sets each numeric value to NaN, Infinity, −1, 0 and 1e18,
   alone and on the nodes of a starter, and every value at once. Each solve gives finite figures
   or an issue that names the value.
1. **Index the design** — `design-index.ts`. Read the nodes, the edges and the request classes in the
   order of their ids (`id-order.ts`, _2026-12-25_, the classes _2026-12-29_), so the order in the
   file changes no figure. Resolve every
   node's capacity against the registry and its own sparse params; index edges by source; mark which edges a caller waits
   on (`sync`, or `async` with `awaited`); collect the write request classes.
2. **Entry rates** — where each workload request class enters and at what rate, scaled by the
   traffic factor. `workload.ts`.
3. **Propagate to a fixed point** — `graph.ts`. The state iterated is one thing: the offered
   load at every node, per request class. Each round derives what was served, walks the graph for
   latency and failure, and pushes load down every edge — including the extra attempts
   retries provoke — until the offered map stops moving.
4. **Settle every node** — `solve.ts`, `node-state.ts`. Utilisation, status, occupancy,
   queue depth, latency, failure and a derivation per node.
5. **The headline** — throughput, three latency quantiles, error rate, availability, cost.
6. **Issues the solve itself can make** — did it converge, is a cycle's latency bounded.

Rules run afterwards, against the design and this output, and are not part of the model.

`solve` also takes an optional counter, `work`, and adds to it in place. `nodeWalkCount` counts each
node that a walk computes and does not read from its memo. `fitCount` counts each retried call that the
solve fits. `trialCount` counts each trial of a ceiling search. It is test instrumentation: only the
tests and the bench give it, and it does not change a figure.
`tests/simulation/solver-scaling.test.ts` sets bounds on these counts, because a machine cannot change a count.

Load is a vector per request class from the first line (invariant 2). Everything below is stated per
node per request class unless it says otherwise.

---

## 1. The node

### 1.1 What the registry states and how a design overrides it

The registry states capacity **per replica**: a request rate (`replicaCapacityRps`), a service-time pair (p50,
p99), an admission ceiling, a bounded queue, a shed threshold, a base error rate, a cost weight,
and for the two archetypes that need them a hit rate and a sharding block. `component.ts`.

| Choice                                                                                                              | Reason                                                                                                                                                                                                                                                                                          | Where                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A design's `params` are sparse and only what the user touched                                                       | invariant 3; a resolved default written into a design is a claim the user did not make                                                                                                                                                                                                          | `CLAUDE.md`                                                                    |
| Params fold in **registry-declared** order, not object-key order                                                    | determinism (invariant 1); key order is an accident of construction                                                                                                                                                                                                                             | `node.ts` `buildDeclaredOverrides`                                             |
| Every default is decided once, in `withSolverDefaults`                                                              | `?? 0` at each call site put a modelling decision in four places that could drift                                                                                                                                                                                                               | `node.ts` `ResolvedCapacity`                                                   |
| Overriding only the p50 **scales** the p99 to keep the registry ratio; a stated p99 **replaces** it                 | tuning a component's own work shifts the curve; a measurement is not a correction to an assumption                                                                                                                                                                                              | `node.ts` `resolveServiceTime`                                                 |
| A p99 below the p50 is clamped to the p50 rather than refused                                                       | invariant 6, always simulable; a component shipping such a pair fails at load instead                                                                                                                                                                                                           | `node.ts` `resolveServiceTime`, `component.ts`                                 |
| Every numeric field is clamped to `SOLVER_FIELD_DOMAIN` after resolution                                            | the clamp and the registry check read one table; when they were two, `keySkew` authored as a 1–20 ratio pinned to 1 and cost a component 92% of its throughput                                                                                                                                  | `node.ts` `withSolverDefaults`                                                 |
| `replicaCapacityRps` absent derives from `concurrency / p50` (Little's Law)                                         | a socket server's ceiling is how many it holds and for how long, not a rate anyone measures; reached by `realtime-server` and `cold-storage`                                                                                                                                                    | `node.ts` `getRpsFromConcurrency`                                              |
| `parallelServers` absent resolves to `replicaCapacityRps ×` the mean service time `/ 1000`                          | Little's Law at capacity: the count held at saturation is the parallelism, and the whole service time then queues. The mean comes from the log-normal fit of the pair. A rate that comes from the threads keeps the threads as its count. Each component that declares no count takes this path | `node.ts` `getServers`, `component.ts`, `scope-queueing-discipline.md` §2, §14 |
| Two Little's Law checks at load: `concurrency ≥ rps × mean` and `parallelServers ≤ rps × mean`                      | a component that cannot hold what it claims to serve reports `queueing` at half load; a component declaring idle servers at its own capacity would inflate more service time than exists                                                                                                        | `component.ts` `superRefine`                                                   |
| Each component has a setting for its throughput and its own error rate, and each store has one for its service time | a measured figure replaces the figure of the registry. With no value in a design, no number moves                                                                                                                                                                                               | the registry files                                                             |
| The default of a setting is the capacity that it affects                                                            | an empty field shows the default, so the two must be the same figure                                                                                                                                                                                                                            | `component.ts` `superRefine`                                                   |
| Text params never reach the solver                                                                                  | invariant 10; keeps LLM plausibility out of the numbers                                                                                                                                                                                                                                         | `node.ts` `buildDeclaredOverrides`                                             |

**On the SQL Store, the service time moves the reads only.** No setting moves `writeServiceTimeMs`.
The Realtime Server and Cold Storage have no throughput setting, because a stated rate stops the
rate that comes from their concurrency.

**Both Little's Law checks and the derived `c` use the mean, which is what the law wants.** The
mean of a log-normal pair is `p50 × exp(σ²/2)`. It is 14–35% above the median for each component with
a service time, apart from `cold-storage` at 2.4% and `realtime-server` at 0%. Until
2026-12-08 all three used the median, so the board read 14–35% fewer servers than the event
simulation. That overstated congestion by 0.6 to 13 points at ρ = 0.9 (§9.5). The share of
`getContendedShare` (§2) still divides by `rps × p50`. So the two components that declare a count,
the Redis cache and the key-value store, did not move.

### 1.2 What a fleet can absorb

| Choice                                                                                                                                                                              | Reason                                                                                                                                                                      | Where                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Reads scale with `replicas`; nothing subtracts for partitioning                                                                                                                     | a partition is readable from every machine holding a copy                                                                                                                   | `node.ts` `toCapacity`, `scope-sharding.md` §8                                          |
| A write is charged `replicationFactor = max(1, replicas / shardCount)` reads, datastores only                                                                                       | a write is applied to every copy; a shard is a unit of serialisation for writes and only writes                                                                             | `node.ts` `writeCostMultiplier`                                                         |
| The hottest shard's ceiling is the machines that hold a copy of it, `replicationFactor × replicaCapacityRps`, `min` against the fleet's total                                       | a partition taking most of the traffic gets most of each machine that holds it; the old form handed it a fraction of the fleet                                              | `node.ts` `toCapacity`, `scope-sharding.md` §3                                          |
| `hottestShardShare = 1/n + keySkew × (1 − 1/n)`                                                                                                                                     | at skew 0 the hot shard takes an even share, at 1 everything                                                                                                                | `node.ts` `toCapacity`                                                                  |
| Cost is `costUnits × replicas`, unaffected by skew                                                                                                                                  | cost is what is provisioned, not what is reachable                                                                                                                          | `node.ts` `toCapacity`, `docs/roadmaps/05-fallbacks.md`                                 |
| An autoscaling fleet is sized on the load that its rate limit lets in, which is all the **offered** load with no limit, at `targetUtilisation` (default 0.7), floored at `replicas` | a planner asks how many machines this much traffic needs; it cannot see a hot partition or a single writer, which is what lets autoscaling reveal the tier that cannot grow | `node.ts` `getScaledReplicas`, `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md` |
| Offered, not served, sizes the fleet                                                                                                                                                | scaling on served would hold shedding steady forever                                                                                                                        | `node.ts` `getScaledReplicas`                                                           |

The default target is 0.7, where teams usually hold an autoscaler, with room for a spike above it.

`evenlyDistributedUtilisation` gives the utilisation at an even key. The gap between it and `utilisation` is the cost of the skew.

`skewPenalty` is the capacity ratio, `nominalRps ÷ effectiveRps`. It equals `utilisation ÷ evenlyDistributedUtilisation` on read traffic only, because `utilisation` charges writes and the even-key figure does not.

**Utilisation is the busiest replica's.** On an unsharded store `(reads + writes × N) / (N ×
rps)` equals `(writes + reads / N) / rps`: one box taking every write plus its share of the
reads. `tests/simulation/node.test.ts` pins the identity. Every reader of a rate charges writes this way
(§1.4).

### 1.3 The picture of one node

Six numbers, and this is where each one acts. The model is a tiered picture: requests in
service, requests admitted but waiting on a thread or on something downstream, a backlog in
front of the door, and what is refused.

```
offered ──► servedFraction: refuse (offered − effectiveRps × shedAbove)⁺      shedAbove
   └──► served
         ├─ ρ = served / effectiveRps ──► congestion(c = parallelServers, ρ, Cs²)   §2
         ├─ offered ≥ effectiveRps ──► latency = service + queueCapacity × replicas / nominalRps
         ├─ inFlight = Σ served × mean(total latency) ──► ≥ concurrency × replicas ⇒ queueing
         └─ card backlog = min(inFlight − concurrency × replicas, queueCapacity × replicas)
```

| Field                | Acts on                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `replicaCapacityRps` | every ρ; the default `c`                                                                                     |
| `serviceTimeMs`      | the default `c` (mean, or the p50 where the rate comes from the threads); the latency pair; occupancy (mean) |
| `concurrency`        | `inFlightRatio` and the `queueing` status; the thread-pool ceiling; the realtime ceiling                     |
| `queueCapacity`      | the drain plateau at a full queue; the cap on the card's queue figure                                        |
| `shedAbove`          | the served ceiling, and so the shed rate                                                                     |
| `parallelServers`    | congestion width only                                                                                        |

Coherent as tiers — `c` bounds own service, `concurrency` bounds own service plus everything
parked waiting downstream, and nothing between them queues, which is physically right — with
one incoherence the audit records rather than resolves, and one split that is deliberate:

- **`queueCapacity` is two queues.** The drain plateau reads it as requests waiting to be served;
  the card's figure reads it as overflow beyond the thread pool. Redis's own registry note says
  it is "connections waiting to be accepted, not commands waiting to run", and the drain then
  treats it as commands.
- **ρ is two quantities, on purpose.** The status and the shedder divide write-charged offered
  load by capacity. The walk divides write-charged served load, so the queue runs on what got in.
  The two agree where a node sheds nothing — §1.4.

### 1.4 Utilisation, and the write charge

| Reader                              | Numerator                 | Denominator    | Where             |
| ----------------------------------- | ------------------------- | -------------- | ----------------- |
| `NodeState.utilisation`, status     | offered, write-charged    | `effectiveRps` | `solve.ts`        |
| `getThroughputShare` (what is shed) | offered, write-charged    | `effectiveRps` | `design-index.ts` |
| the walk (congestion)               | **served**, write-charged | `effectiveRps` | `walk.ts`         |

The served/offered split is deliberate: a shedder refuses work before saturation so the survivors
see a bounded queue, so the queue runs on what got in.

**Every reader charges writes**, through one `getChargedRpsAt` in `design-index.ts`. A read is served
by one replica and a write by every copy of its partition, so a rate is not comparable to
`effectiveRps` until the writes in it are converted. That was not always true, and the gap was the
audit's highest-ranked defect: the charge reached the displayed utilisation and the status and
nothing else, so an unsharded store the face reported at 300% served every request, queued nothing,
and still fired every rule keyed on `saturated`. Fixed 2026-09-01. The same two-replica store
offered 8,000 rps now serves 7,200 as reads and 3,600 as writes, and `checkout.fan-out`'s `ledger`
sheds from 4.25×, by the steps of the slider, rather than sitting at 122% serving everything.
`docs/evidence/scope-simulation-audit.md` N1.

A write also costs its own work. `writeServiceRatio` is `writeServiceTimeMs ÷ serviceTimeMs` at the p50, and it
multiplies `replicationFactor` in `writeChargeMultiplier`. With no write time, it is 1. The ratio uses the
p50, not the p99, because the average work of a request fills a fleet, and a tail does not. The write
time uses the kind of a request class and not its id, because a component cannot know the ids that a
design declares.

The fleet is still sized on **uncharged** load, matching `getScaledReplicas`: an autoscaler
answers the rate that its rate limit lets in, and cannot see that a write costs more than a read any
more than it can see a hot partition. With no limit, that rate is all the offered load (§1.8).

### 1.5 Status

| Status      | Condition                                          | Word on the legend |
| ----------- | -------------------------------------------------- | ------------------ |
| `down`      | has a ceiling and runs zero replicas               | Down               |
| `idle`      | offered nothing                                    | No traffic         |
| `healthy`   | no ceiling at all (a source), or none of the below | Healthy            |
| `saturated` | ρ ≥ 1                                              | Saturated          |
| `shedding`  | ρ > `shedAbove`                                    | Shedding           |
| `limited`   | its stated rate limit refuses load (§1.8)          | Rate limited       |
| `queueing`  | the thread pool is at its limit (§1.7)             | Thread pool full   |

These seven values are the load status, `loadStatus`. The rules read it. The node status,
`status`, adds three values and is the one word that the board and the command line show:

| Status        | Condition                                         | Word on the legend |
| ------------- | ------------------------------------------------- | ------------------ |
| `failing`     | error rate ≥ 1% (`FAILING_ERROR_SHARE`)           | Failing            |
| `unconverged` | on the loop of the issue `solve.did-not-converge` | Never settles      |
| `retry-storm` | the target of a call in a retry storm (§4)        | Retry storm        |

The node status is the first value that applies, in this order: `down`, `unconverged`,
`retry-storm`, `saturated`, `shedding`, `limited`, `queueing`, `failing`, `idle`, `healthy`
(`packages/kzkt/src/simulation/node-status.ts`). A limit at the node itself comes before errors
from below. Headroom does not stop at `failing`, because a failing node takes its errors from
what it calls, and the limit is that node's.

**Past the break.** Past the point where a node refuses calls, the model gives an estimate and not
a measurement. `solve()` marks those figures in one place (`packages/kzkt/src/simulation/past-the-break.ts`),
and each surface rounds and marks them with ≈:

- `isPastBreak` on a node: its latency and errors. The node is `saturated`, `shedding` or `limited`,
  or its status is `failing` or `unconverged`. A node that waits through a sync call on a node past
  the break is past it too. A node that only queues (`queueing`) gets no ≈. Its figures have the
  errors of §8 items 20, 21, 33 and 43.
- `isRatePastBreak` on a node: the requests per second that reach it. A node that refuses feeds
  them, or retries that add 1% of calls or more to a node past the break. Retries into a node with
  room get no ≈, because the model gives that rate well.
- `isPastBreak` and `isRatePastBreak` on an edge, with the same meaning, and `isPastBreak` on the
  system where a node where traffic enters is past the break.
- A solve with no final value (`solve.oscillates`, `solve.did-not-converge`) marks every figure.
- In a retry storm (§4), `isPastBreak` is on the system, so each figure of the system has ≈.
- Traffic, replicas, capacity, utilisation, cost and the headroom factor get no ≈.

A latency or a rate rounds in steps that add at most 12.5% to its error. From 1 to 1.9, the step is 1
in the second digit. From 2 to 4.9, the step is 5 in the second digit. From 5 to 9, the figure keeps
one digit. An error share rounds the same way, on its smaller side: the share that fails or the share
that the node answers. So 792 ms is ≈800 ms, 246 ms is ≈250 ms, 1.4 s stays ≈1.4 s, and 95% stays
≈95%.

The rate on a meter keeps two digits, because the meter sets it over the capacity and beside the
utilisation. Where two digits move that quotient more than three points, the rate stays exact. A flag
is present only where it is true.

A comparison of two solves compares the rounded figures when either side is past the break. Two
figures that round to one value are "about the same", and the surface does not call one better.
A screen reader says "about 800 ms" and does not read the sign.

The legend uses the words of the inspector, `STATUS_LABEL`. A full pool refuses the requests
that do not fit, so `queueing` paints orange, as `shedding` does, and its badge shows the share
refused. A rate limit refuses the requests above it, so `limited` paints orange too, and its badge
shows the share refused.

**Strictly above, because `getThroughputShare` is.** The served rate is capped at `effectiveRps ×
shedAbove`, so a node sitting exactly on its threshold serves everything it was offered. Read
inclusively, the two halves of one threshold disagreed — and not at a knife edge: a node whose
upstream's shed cap equals its own capacity times its own threshold lands on it exactly and stays
there at every traffic level above the upstream's saturation. Two app servers of the same size in
a chain do it, and a real board showed `Shedding 95%` beside `Shed 0.0%`, unchanged from 3× to
16×. `docs/evidence/scope-simulation-audit.md` N9.

**One cause, and it used to have two.** `queueing` also fired on `ρ ≥ 0.7`, a threshold
calibrated when congestion there was 3.3×. Under a model that knows a component's parallelism it
is 1.00 to 1.05, so the word promised a queue that was not there: a real board read `Queueing 77%`
beside `Queued 0` on a node whose tail was four tenths of a millisecond above its declared one.
Two rules the codebase had already written settled it — `colours.ts` says a status colour means
something is wrong, and `renderUtilisationBar` says length is how full while the icon is how bad.
Spare capacity is a fullness fact, and the gauge already draws it positionally with each
component's own `shedAbove` ticked on the track. The badge's own copy had never described the
branch either; it said "throughput still has room", which is the opposite of what it fired on.

Measured before it went: four node-rungs in the corpus changed, no rule issue moved, and two
breaking points disappeared naming nodes that never shed at any rung on the ladder.

**What it costs, stated rather than buried.** Between 70% and its own shed threshold a node reads
`healthy` while its tail runs up to about 1.4× its declared one — 5% at the worst point the
shipped corpus reaches, more on a design that sits nearer the threshold. The gauge, its tick and
the p99 carry that instead of the word. A threshold on congestion rather than on
utilisation was the obvious follow-up; it was **asked and declined the same day** — see below.
`docs/evidence/scope-simulation-audit.md` N6.

**A congestion threshold was asked and declined (2026-09-01).** The replacement for the removed
0.7 would be "this node's own latency is materially above its declared one", which is per component
and derived rather than global and arbitrary. Measuring where congestion crosses 1.10 against each
component's own shed threshold is what settled it:

| component      | crosses 1.10 at | sheds at |     band |
| -------------- | --------------: | -------: | -------: |
| `cdn`          |           0.971 |     0.98 |  0.9 pts |
| `nosql-store`  |           0.890 |     0.90 |  1.0 pts |
| `api-gateway`  |           0.945 |     0.97 |  2.5 pts |
| `sql-store`    |           0.853 |     0.90 |  4.7 pts |
| `app-server`   |           0.890 |     0.95 |  6.0 pts |
| `worker`       |           0.857 |     0.95 |  9.3 pts |
| `vector-store` |           0.795 |     0.90 | 10.5 pts |
| `cache`        |           0.833 |     0.95 | 11.7 pts |

**The band width is the parallelism, inverted.** A 200-way CDN goes from not queueing to shedding in
nine tenths of a percentage point; Redis, one thread behind a network round trip, has twelve points
of room. So the reason 0.7 felt wrong was not that the number sat in the wrong place — it is that
for nine of the thirteen components of 2026-09-01 there is no gradual-degradation regime to name at all. The status
ramp wants a "getting worse" step and the model says, correctly, that a wide queue does not have
one. On the traffic ladder a one-point band almost never contains a rung.

Two things follow, and they are the terms to re-ask on. If it is ever built it should be a **rule**
rather than a status: a rule may be conditional by nature, so firing only where a ramp exists is
fine rather than uneven, it carries an explain, and it spends no colour in a band where nothing is
refused. And §1.6's `in queue` row may already be the answer — it states the same fact as a number,
per node, with no threshold and no arbitrary cut. **Re-ask when a component with genuinely low
parallelism enters the registry**, where the band is wide enough to be worth a word.

### 1.6 Occupancy and the queue figure

**Two queues, and the inspector names them apart.** `in queue` is the node's own wait — the
`queueingMs` half of `LatencySplit`, which was computed on every solve and drawn nowhere, while the
face's `waiting` row drew the downstream half. So the one part of a node's latency that is this
node's own fault was the invisible one, and a card could read 62.0ms beside `Queued 0` with 17 of
those milliseconds being its queue. It is a TIME rather than a count, because that is the unit the
model carries; a count would be Little's Law applied a second time.

`NodeState.backlog` is in-flight work past `concurrency`, capped by the declared
queue — the buffer `Baseline` calls the queue in FRONT of the component. It was labelled
`queued`, which is why the two could not be told apart.

Little's Law on the **served** rate and the **mean** total wait, summed over request classes: `L = Σ
λ_c W_c`. Served, because a request refused at admission occupies nothing; the mean, because
the law is about means and the p99 overstated occupancy by the width of the tail (about 4.6×);
per request class, because pairing the total rate with the worst request class's wait charged a slow
trickle's wait to all the traffic. The mean comes from the fitted pair (§3.5). The card's
`backlog` is in-flight beyond the thread pool, capped by the declared queue.

### 1.7 The thread pool ceiling

**A node with a thread pool serves at most its threads over the time that each request holds a
thread** _(Phase 56, step 2)_. The hold is the own work of the node and the wait on each
synchronous call that it makes. Before this, a pool full of waits served all of its load, and
`held-slots` answered 313% more than the event simulation (§9.2).

**The pool of a replica is a closed network** _(Phase 56, second pass, 2026-12-09)_. Each thread
holds one request. The request works on one of the servers for its service demand, and then it
waits on its calls. So a request can wait for a server while it keeps its thread, and the pool
fills below `threads ÷ holdingTimeMean`. A request that finds each thread busy waits for one, below the
limit too. That wait is the pool wait.

| Choice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Reason                                                                                                                                                                                                                                               | Where                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `ceiling = threads / (ownWork + callWait + poolWait)`, `threads = concurrency × replicas`                                                                                                                                                                                                                                                                                                                                                                                             | Little's law on the pool: a thread serves one request for the time that it holds it                                                                                                                                                                  | `node-state.ts` `derivePoolCeiling`                              |
| `ownWork` and `callWait` split the mean holding time. Each part gets the share that its own mean has, and each mean comes from the two quantiles of that part                                                                                                                                                                                                                                                                                                                         | the mean of a sum is not the sum of the two means. So each term is a share of the holding time, not a mean, and neither term is negative                                                                                                             | `walk.ts` `getHoldingTimeSplit`                                  |
| The mean holding time comes from the p50 and the p99 of each path through the node                                                                                                                                                                                                                                                                                                                                                                                                    | the walk carries two quantiles and no mean. §8 item 21 gives the cost                                                                                                                                                                                | `walk.ts` `getHoldingTimeMeanMs`                                 |
| Where a share of the requests makes a call, the mean holding time is a mix over the sets of calls that a request can make. A set has its probability, and its two quantiles are the own work plus the longest wait of the set. The calls are independent                                                                                                                                                                                                                              | a request that does not make a call holds no thread for it. One pair for each request gave a step at a share of 50% (§8 item 21)                                                                                                                     | `walk.ts` `toMixedMean`                                          |
| A node that answers a share of the requests itself, such as a cache, keeps one pair for each request                                                                                                                                                                                                                                                                                                                                                                                  | its hits and its misses are two paths too, but that mix has no check yet (§8 item 21)                                                                                                                                                                | `walk.ts` `walkDownstream`                                       |
| A call with one attempt counts the share that its target refuses at the wait of the other calls of the request                                                                                                                                                                                                                                                                                                                                                                        | a refused call returns at once, so it holds no thread for the wait of the target (§8 item 26)                                                                                                                                                        | `walk.ts` `listRequestClassHolds`                                |
| The search reads the effective holding time: `threads ÷` the most that the closed network of one replica serves                                                                                                                                                                                                                                                                                                                                                                       | the wait for a server is inside the threads, so a pool with few threads above its servers fills below `threads ÷ holdingTimeMean` (§8 item 24)                                                                                                       | `closed-network.ts` `getClosedNetworkRps`                        |
| The limit of a pool is the larger of the limit for exponential work and a limit from Kingman's wait at `(Ca² + Cs²) / 2`, and never above `threads ÷ holdingTimeMean` or the rate of the servers. `Cs²` is the spread of the own work, and `Ca²` the largest spread of a call. Each counts as 1 unless it is measured, the floor of §2.1. A call counts as 1 where some requests do not make it, where a request can make it more than once, or where the callee waits on such a call | the limit for exponential work is exact for that work and low for work that varies less. Kingman's wait is right as the work becomes constant and too long in a closed loop where the work varies. Each is low where the other is right (§8 item 35) | `closed-network.ts` `getClosedNetworkRps`, `pool-variability.ts` |
| The check for a pool with room reads the same hold as the search                                                                                                                                                                                                                                                                                                                                                                                                                      | with two holds, the served rate of a pool fell at some steps as the traffic increased (§8 item 44)                                                                                                                                                   | `iteration-facts.ts` `resolveIterationFactsAndHolds`             |
| Past its shed threshold, a node with measured service times keeps the pool wait for exponential work, where that pool keeps up. A full queue empties at the limit of the pool where that limit is between the threshold and the rate                                                                                                                                                                                                                                                  | the event simulation has no shed threshold, so it cannot measure a shorter wait there. The threshold admits less than such a pool serves, so the search sets no ceiling, and the pool still holds back a full queue (§8 item 35)                     | `walk.ts` `getPoolWaitBelowLimit`, `getFullServiceRps`           |
| The p50 adds `ln 2 ×` the mean pool wait. The p99 takes the larger of two sums, each the p99 of one part and the mean of the other. The p99 of the wait is not above the wait of a full queue                                                                                                                                                                                                                                                                                         | the product owner decided the form on 2026-12-08. §8 item 35 gives its error                                                                                                                                                                         | `walk.ts` `getLatencyWithPoolWait`                               |
| A pool of more than 1,024 threads has no pool wait below its limit                                                                                                                                                                                                                                                                                                                                                                                                                    | at 0.95 of the limit, the wait that this leaves out is 0.13% of the hold or less. At 0.99, the p99 of the wait of 1,025 threads is 41% of the hold                                                                                                   | `closed-network.ts`                                              |
| A node that the search leaves with no ceiling waits the drain of a full queue where the rate that it serves reaches the limit of its pool                                                                                                                                                                                                                                                                                                                                             | without it, a retried call into a pool at its limit kept a state without the storm (§8 item 33)                                                                                                                                                      | `walk.ts` `getPoolWaitBelowLimit`                                |
| `queueing` shows where a node serves at its ceiling or reads its pool at its limit. A node that no ceiling can limit shows it where the requests in flight reach its threads                                                                                                                                                                                                                                                                                                          | a ceiling counts the wait for a server, and the count of the requests in flight does not                                                                                                                                                             | `node-state.ts` `toNodeState`                                    |
| `poolWait = threads ÷ rate − holdingTimeMean` in a full node. Below the limit, the wait of a flow-equivalent server on the closed network, less the wait for a server that §2 charges                                                                                                                                                                                                                                                                                                 | a request in a full node keeps its thread for that time, and the latency of the node includes it. The wait for a free thread is the drain. Below the limit, a request that finds each thread busy waits for one (§8 item 28)                         | `closed-network.ts` `getPoolWaitMeanMs`, `getPoolWait`           |
| Each round finds each ceiling inside itself, from the offered rates of the round                                                                                                                                                                                                                                                                                                                                                                                                      | a search across rounds did not settle with an edge that retries                                                                                                                                                                                      | `ceiling.ts`                                                     |
| A node gets the load that its callers send under their own ceilings                                                                                                                                                                                                                                                                                                                                                                                                                   | a retried tree has two fixed points, and this takes the one without the storm                                                                                                                                                                        | `offered-loads.ts`                                               |
| A ceiling on a step stops 0.1% below it, `STEP_MARGIN`                                                                                                                                                                                                                                                                                                                                                                                                                                | at the step the queue of a callee fills and the hold jumps. Below it, the pool keeps up                                                                                                                                                              | `ceiling-search.ts`                                              |
| A step closes on a callee queue within 0.2% of filling, else on the fullest full queue                                                                                                                                                                                                                                                                                                                                                                                                | a jump in the hold can come from no queue (§8 item 21). The nearest queue at any distance was wrong                                                                                                                                                  | `ceiling.ts`                                                     |
| The inspector shows the derivation of the pool rate, under "What its threads can serve"                                                                                                                                                                                                                                                                                                                                                                                               | the user can argue with a figure only when its terms show. The pool wait selects its call                                                                                                                                                            | `reading-sources.tsx` `CeilingFormula`                           |
| Where the pass that shares a full node sets the ceiling of a caller, the derivation shows the hold below the step. `poolWait` holds the shared wait.                                                                                                                                                                                                                                                                                                                                  | the settled walk does not see that wait, so its terms gave a ceiling on `checkout.fan-out` at 7.05× to 8.5× and at 15× to 20×, 5 to 11% low. No figure moved.                                                                                        | `shared-wait.ts` `toSharedWaitTerms`                             |

Measured on 2026-12-12: a second replica clears three of four full pools, an async call or a zero
`networkMs` clears all four, and a timeout clears none.

**The p99 of a held pool can fall when a scaler adds a replica** _(2026-12-14)_. A caller held at
the step of a full store waits more with each replica, because its pool wait is a remainder (§8
item 39). With enough replicas the store refuses calls at once, so the hold falls, and later the
pool is free. The event simulation falls the same way, but one replica later than the board
(`pool-on-a-full-store-10` to `-12` in §9.2, §8 item 40).

**The mean hold counts a call by the share of the requests that make it** _(2026-12-27)_. Before, a
call that fewer than half of the requests make held no thread at the p50. A call that more than
half of them make held a thread in each request. So the ceiling of the caller had a step at a
share of 50%. Now each set of calls that a request can make is one path, with its probability.
§8 item 21 has the figures.

The step rule changed on 2026-12-07. On `checkout.fan-out` at 16×, the root of orders sat on a
jump in its hold. The precision of the search then decided its step. It closed on the history
cache, which was 3.7% full, or on the full ledger. The shared wait of §4 ran only with the
ledger, so it went on and off between rounds, and a storm start took 39 rounds. It takes 16.

### 1.8 A stated rate limit

**A node can state a rate limit. It lets in the requests up to the limit, and it refuses the
others at once** _(Phase 66, 2026-12-13)_. A third-party API documents its limit, for example 100
requests each second, and the team cannot add replicas to it. So the board reads the limit as a
hard limit, and not as a queue. `rateLimitRps` holds the limit, for all traffic or for each
request class (FORMAT §5.3). An API gateway, a load balancer, a sidecar and a third-party API can
state one.

| Choice                                                                                                                                                                          | Reason                                                                                                                                                                                                                                                              | Where                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| A limit for all traffic lets in `min(offered, limit)`, the conforming rate, and shares it across the request classes in proportion                                              | a provider counts each request against one limit                                                                                                                                                                                                                    | `design-index.ts` `getConformingRates`                    |
| A limit for each request class lets in `min(offered, classLimit)` for that class. A class with no limit gets in whole                                                           | a gateway can limit one route and not the others                                                                                                                                                                                                                    | `design-index.ts` `getConformingRates`                    |
| The limit comes before the rate of the node. The node serves its share of what it lets in                                                                                       | a refused request does no work, so it uses no capacity and makes no queue                                                                                                                                                                                           | `design-index.ts` `getThroughputAt`, `iteration-terms.ts` |
| A refused request fails at once, with no wait. It counts as shed and in the errors of the node                                                                                  | a provider returns a 429 in one round trip                                                                                                                                                                                                                          | `solve.ts`                                                |
| A limit for each request class puts its refusals on the class that it limits. The error rate, the hold of the caller and the retries of each class read the share of that class | a gateway that limits checkout refuses no browsing request                                                                                                                                                                                                          | `iteration-terms.ts` `getShedRateFor`, `walk.ts`          |
| An autoscaler sizes the fleet on the conforming rate. The replicas and the cost follow that rate                                                                                | a refused request does no work, so it adds no replica                                                                                                                                                                                                               | `design-index.ts` `sumConformingRpsAt`, `solve.ts`        |
| The search for a pool ceiling and the shared wait charge a limited node for the conforming rate, as the walk does                                                               | a refused request does no work, so it does not fill the queue that callers wait in                                                                                                                                                                                  | `ceiling.ts`, `shared-wait.ts`                            |
| Utilisation is the conforming rate over the capacity. The derivation shows the offered rate too                                                                                 | the meter shows how full the fleet is, and the row "Limit" on the card shows the limit                                                                                                                                                                              | `node-state.ts` `deriveUtilisation`                       |
| `limited` where the node lets in less than it is offered, and its fleet does not saturate or shed                                                                               | where both apply, the fleet is the first cause                                                                                                                                                                                                                      | `node-state.ts` `toLoadStatus`                            |
| With no limit, the same rates go through the same arithmetic                                                                                                                    | a design with no limit solves bit for bit as before                                                                                                                                                                                                                 | `design-index.ts` `getConformingRates`                    |
| A retry into the limit is one more request against it. `retry.into-rate-limit` names it                                                                                         | the provider counts each attempt                                                                                                                                                                                                                                    | the walk, as for each retry                               |
| `retry.into-rate-limit` reads `refusedShare` on the edge: the share of its retried calls that the limit refuses. It is a number, not the status `limited`                       | a limit for each request class refuses some classes and not others, and a class that the edge does not retry spends the limit once. A fleet that is full behind its limit reads `saturated` or `shedding`, which come before `limited`, and its limit still refuses | `refused-share.ts` `getEdgeRefusedShare`                  |

**The board has no burst.** It reads a limit as a flow, and refuses each request above the rate.
A token bucket also admits a burst up to its depth. The event simulation puts a bucket in front of
the service, with a depth of one second of the rate. The rows `rate-limit` and
`rate-limit-retried` give the error (§9.2).
A retried caller reads slow, and §8 item 26 gives the cause.

**A third-party API is somebody else's fleet.** The component `external-api` has no ceiling, no
queue and no replicas that the team can add. So it reads `healthy` or `limited`, and never
`saturated`. The board offers no replica stepper for it, and the inspector no autoscaling.

---

## 2. Congestion

The one term through which latency responds to load at all. Force it to 1 and every board is
flat from 1× to 4× (`scope-queueing-discipline.md` §8).

### 2.1 The formula

    congestion = 1 + contendedShare × (inflation − 1)
    inflation  = 1 + waitRatio(c, ρ) × (Ca² + Cs²) / 2
    waitRatio  = ErlangC(c, cρ) / (c × (1 − ρ))

Kingman in the Allen–Cunneen form: the exact M/M/c wait, scaled by the variability of
arrivals and service. `node.ts` `getStretchFactor`, `getNodeStretchFactor`.

| Term                | Value                                                                                       | Reason                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `c`                 | `parallelServers`, per replica (§1.1)                                                       | a component holds 20 to 1,174 at once by its own arithmetic, apart from the two that declare 1 and the realtime server at 50,000; at that width `1/(1−ρ)` overstated inflation ten-fold at ρ = 0.9, measured on a virtual-clock M/G/c (§10 of the scoping note)                                                                                            |
| `ρ`                 | served / effectiveRps, clamped to 0.985                                                     | at exactly 1 the answer is infinity and a chart cannot draw that; past full the drain plateau takes over (§2.4)                                                                                                                                                                                                                                            |
| `Ca²`               | 1, fixed                                                                                    | nothing in the schema can say how bursty arrivals are; measured burstiness moved p99 by 7% where the old model was out by 400% (§8 of the scoping note)                                                                                                                                                                                                    |
| `Cs²`               | `e^{σ²} − 1` from the log-normal fit of (p50, p99); **floored at 1 unless measured**        | every corpus ratio is tighter than the 6.93 where `Cs² = 1`, so face value would loosen every component on `rule-of-thumb` numbers; a fat tail is never gated because a model may always be told it is in more trouble (§12–13)                                                                                                                            |
| "measured"          | both halves of the pair carry `provenance.source: "measured"`, or the tier is `benchmarked` | an OpenTelemetry import writes exactly that; a measured median under an assumed tail is refused, and `derived` is not `measured`                                                                                                                                                                                                                           |
| `getContendedShare` | `parallelServers / (rps × p50)`, clamped to 1                                               | Redis holds 50 in flight on one thread: 2% of its millisecond queues and the rest is a round trip; the share is 1 for every component that does not declare the field (§14)                                                                                                                                                                                |
| Erlang-B            | by the recursion, not the factorial form                                                    | `cdn` implies 269 servers and `269!` is not a double                                                                                                                                                                                                                                                                                                       |
| `c` cap             | 100,000 servers, for this recursion and the shallow buffer's _(2026-12-09)_                 | each takes one step for each server, and two sliders at their maximum give 8.6 × 10¹¹; the cap can only overstate the wait, by at most the wait ratio at the cap, 6.5 × 10⁻¹⁰ at ρ = 0.985, times (1 + Cs²)/2; ρ never passes 0.985 here, so that is under 0.003% for any Cs² up to 100,000; the corpus stops at 1,174, and the realtime server has 50,000 |

For the mean wait, the formula is exact for M/M/1, M/D/1, M/G/1 and M/M/c, and approximate for the
general multi-server case. The board applies it to the p50 and to the p99, and there it is not
exact (§2.3).
Measured against a run: Erlang-C alone is 84% high on a deterministic single server and 56%
LOW on a heavy-tailed one; with the variability term both land near one percent.
`tests/simulation/queueing-closed-form.test.ts` is the instrument, seeded and deterministic.

**And it is the only one.** A literature assessment went looking for a published error envelope
for this exact combination — a two-moment wait distribution, ρ to 0.99, `c` to 200, log-normal
service — and there is none: the published figures are for single-server tail percentiles or for
two-moment means, neither of which is the regime this corpus lives in. So that file is not
scaffolding to be replaced once better sources turn up; it is what answers any question about
how wrong this model is, and anything that changes the congestion reader earns a row in it
before it lands. `docs/evidence/scope-literature-assessment.md`.

**Reductions, each pinned by a test:** one server and `Cs² = 1` is `1/(1−ρ)`, the model this
replaced; `Cs² = 0` at one server is M/D/1; share 1 is plain Kingman; share 0 is no
congestion.

**Against the factor that it replaced** _(measured again 2026-12-11)_. The reference is a
virtual-clock M/G/c with the log-normal service of each component. At 20 to 587 servers and ρ from
0.5 to 0.95, the old factor `1/(1−ρ)` gives a p99 100% to 1,900% high. This factor gives a
p99 −0.2% to +41% off, and a p50 −3.8% to +9% off. The figure is for the factor alone, with no
thread pool, no queue limit and no shed (§2.4).

The measurement covers the 15 server counts of the registry of 2026-12-11, with three seeds at each
point. Since 2026-12-16 the object store has 1,174 servers and not 587. Its row, measured on
2026-12-28, is inside these ranges. The summary line of the testbed stops at 587 servers and leaves
it out. The servers come from the mean service time (§1.1). `docs/evidence/testbeds/erlang-c/old-and-new-factor.ts`
prints the table and the ranges in about 35 s, and writes no file. The ranges of 2026-09-01 were
+96% to +1,920% and −2% to +40%, and the message of commit `ab132ce` is their one record.

**A shallow buffer is an M/M/c/K queue** _(2026-12-09)_. A replica has a shallow buffer where its
threads and its queue leave 64 places or fewer above its servers. There, `waitRatio` is the mean
wait of an M/M/c/K queue over the mean service time, at the served load. Such a node drops a share
of its load below its rate, which is the burst drop. Its drain counts each place above its servers
one time. `finite-queue.ts`. Before this, a node with no queue showed no congestion, and a node
with few threads refused nothing below its rate (§8 item 25).

### 2.2 Per-replica queues, not a pooled one

`c` is per replica and ρ is the fleet's, which under even balancing is each replica's. So a
fleet of N is N independent M/M/c queues at the same ρ, not one M/M/(Nc). Right for a
load-balanced fleet where each replica has its own accept queue; pessimistic against a shared
queue. Nowhere stated before this document.

**The pessimism is the safe direction, and that is now checked rather than assumed**
_(2026-09-02)_. With d ≥ 2 random choices per request the maximum load over n bins is
`log log n / log d + Θ(1)` (Azar, Broder, Karlin & Upfal, "Balanced Allocations"), so a fleet
balanced by anything better than one blind choice sits close to the pooled ideal — which means
N independent queues OVERSTATE congestion, and the default stands. It only matters near
saturation, which is exactly where the trace in `docs/evidence/scope-alibaba-traces.md` §5 could
not test it. `docs/evidence/scope-literature-assessment.md` §1.

### 2.3 One factor, two quantiles — what that costs

The inflation is a **mean** ratio and the walk applies it multiplicatively to both the p50 and
the p99. The table gives the inflation over the unloaded quantile. The exponential rows are the
exact M/M/c values, and the log-normal rows come from a simulated M/G/c:

| c   | service        |    ρ |   p50 |  mean |   p99 | model | additive p99 |
| --- | -------------- | ---: | ----: | ----: | ----: | ----: | -----------: |
| 1   | lognormal 3.75 |  0.9 |  5.89 |  7.01 |  9.27 |  7.22 |         2.94 |
| 1   | exponential    |  0.9 | 10.00 | 10.00 | 10.00 | 10.00 |         2.95 |
| 36  | lognormal 3.75 |  0.9 |  1.10 |  1.08 |  1.03 |  1.08 |         1.03 |
| 36  | exponential    |  0.9 |  1.20 |  1.12 |  1.03 |  1.12 |         1.03 |
| 36  | exponential    | 0.95 |  1.58 |  1.38 |  1.13 |  1.38 |         1.08 |

Until 2026-12-07 the exponential rows came from the same simulation, which was up to 7% from the
exact values. So the log-normal rows give the sign of each error, and their sizes are approximate.

Two regimes, and the mechanism differs between them:

- **At one server** the sojourn distribution widens under load — the p99 inflates more than
  the mean — so the multiplicative form is exact for exponential service and **understates**
  the p99 for a service tighter than exponential. The `Cs²` floor is what keeps the corpus
  safe here: unmeasured tails run at `Cs² = 1`, where the three quantiles inflate alike.
- **At wide parallelism** the queue wait is a near-constant additive shift shared by every
  quantile, so the distribution narrows relatively: the p50 inflates **more** than the mean and
  the p99 **less**. Take exponential service at ρ ≥ 0.9 and 15 to 200 servers. There the
  multiplicative form overstates the p99 by up to 26% and **understates the p50 by up to 14%**.
  Both errors are largest at c = 15 and ρ = 0.95. A service that is tighter than exponential has a
  larger p99 error: `vector-store` at c = 15 is about 40% high at 0.95. A narrow pool errs from
  a lower load: at c = 15 the p50 is already 6% low at ρ = 0.8.

The p50 understatement was the first number in the model known to err in the unsafe direction.
§8 now lists others. Items 16, 17, 20, 23, 27, 33, 35, 46, 47, 50 and 52 each give an error in the
direction that is not safe.

The figures above are for exponential service at the true count of servers. On the corpus as
shipped, the variability floor (§2.1) pushes the other way: it overstates the congestion of a
tight service. Nothing measured the net error on the corpus. The count of servers comes from the
mean service time (§1.1), as in the event simulation, so it adds no error of its own (§9.5).

A quantile-of-sum reading — the fitted service distribution convolved with the
two-point-exponential M/M/c wait — would be right in both regimes, and was **measured and
declined**: it roughly halves the error where `Cs²` is passed through, and helps nothing on the
registry as it ships, because the variability floor (§2.1) already overstates congestion on a
tight service by about as much as the multiplicative form understates its tail. The two are
entangled and only move together. `docs/evidence/scope-simulation-audit.md` §4c. The additive
column shows why it cannot simply replace the multiplicative one: at one server it understates the
p99 by 3.4×.

### 2.4 The drain plateau, and the shed band

A bounded queue cannot hold more wait than its own drain time: at a full queue every admitted
request waits behind `queueCapacity × replicas` requests draining at `nominalRps` — which is
`queueCapacity ÷ replicaCapacityRps`, one replica's queue at one replica's rate — so latency plateaus at
`service + drain` on both quantiles and what grows past that is loss.
`walk.ts`, `node.ts` `getNodeLatencyMs`, `docs/roadmaps/13-closedform-capacity-fixes.md`.

**A queue fills at capacity, not at the shed threshold.** `getNodeIterationTerms` in `iteration-terms.ts` reads
`chargedOffered >= effectiveRps`. This is the M/M/c/K reading: below capacity a wide bounded queue
almost never fills and Erlang-C is the wait; at capacity it fills and every admitted request waits
the whole of it.

**So the wait steps at capacity, and the step is as large as the one below.** In `feed.read-path`
at 12×, `posts` is held at 99.9% of its rate, with a p99 of 19.4 ms at that point. At 12.25× a
caller held at the limit of a second store puts `posts` at 100.3%, with a p99 of 120.6 ms there.

The event simulation has no shed threshold (§9.1), so it cannot measure this step. Without a
shedder, its store moves to a full queue below capacity. Its p99 is 18 ms at 90% of the rate, 19
to 20 ms at 95%, and 29 to 35 ms at 98%. It is 98 to 106 ms at 99%, and 115 ms at 99.5%. At 100.3%
it is 118 ms, and the board gives 120.6 ms. Each figure comes from runs of 90 seconds.

It read "anything is being refused" until 2026-09-01, which every component reaches at its own
`shedAbove` of 0.9 to 0.99 — so the plateau landed on nodes turning away one request in a thousand,
and every scenario stepped there:

| component      |   c | shed | congestion at shed | p99 just below | just above |  step |
| -------------- | --: | ---: | -----------------: | -------------: | ---------: | ----: |
| `app-server`   |  36 | 0.95 |               1.38 |         62.0ms |    215.7ms |  3.5× |
| `nosql-store`  |  36 | 0.90 |               1.12 |         20.2ms |    103.3ms |  5.1× |
| `queue`        |  90 | 0.99 |               1.62 |         24.3ms |    3,348ms |  138× |
| `event-stream` | 160 | 0.99 |               1.33 |         23.9ms |   25,018ms | 1047× |

`shedAbove` is defined as the utilisation at which a component sheds **rather than** queueing, so
the admitted traffic is precisely what the shedder is protecting — the branch contradicted the field
it fired on. The cost of the current reading is stated rather than hidden: between the threshold and
capacity the model treats a declared shedder as holding its queue short, which is the schema's claim
about `shedAbove` and not an independently established fact.
`docs/evidence/scope-simulation-audit.md` §2.

A node with no declared queue has no drain plateau. The ρ clamp of 0.985 is the only limit on its
wait.

**The rate is the fleet's own, not the fleet's reachable rate.** It divided by `effectiveRps`
until 2026-09-03, which is skew-reduced — so a fleet-sized queue drained at a hot shard's rate and
adding replicas LENGTHENED the plateau, overstating `feed.read-path`'s `posts` by 1.775× at 8×
(169.5ms against 103.3ms). Skew reduces what a fleet can reach without slowing the box a hot shard
sits on. `docs/evidence/scope-simulation-audit.md` N5.

**The slots drain at the pace of what is in them.** A queue of commits is not a queue of reads,
so the drain is stretched by `getQueuedServiceRatio`: how much longer than a read the average request
in ONE machine's queue takes — the write's declared duration, weighted by the share of that
machine's queue that is writes. That share is weighted by copies, because replication changes
WHICH requests a machine's queue holds (every write, and its share of the reads), and it stops
there: the replication multiplier that `ρ` and `getThroughputShare` carry says how full the fleet is,
and a wall clock on one machine does not run slower for the copies the other machines apply.
Charging the copies onto the drain was measured first and declined — it doubled
`checkout.fan-out`'s plateau (397ms to 767ms at 8×) on a store that had declared no write time.
With no write time declared the ratio is exactly 1 at any replica count, which is what the
per-replica reading above requires; `sql-store`'s 2× takes that scenario's ledger from 128ms to
249ms at a full queue. Landed 2026-09-03 with the retune. `design/fix.ts` does
not have a copy of this drain: a fix that adds capacity solves the design at each size.
`docs/evidence/scope-simulation-audit.md` §5 item 19.

One smaller thing about the plateau, in the safe direction: a queue too shallow for its own
congestion — `service + drain` below `service × congestion(shedAbove)` — would show latency
falling when shedding starts, which no shipped component reaches.

---

## 3. The edge

### 3.1 Reach and contribution

| Choice                                                                                                   | Reason                                                                                               | Where                                     |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| A cache forwards `1 − hitRate` of a read request class and all of a write request class                  | "a cache does not help writes" has been in `cache.yaml` since it was written                         | `edge.ts` `getForwardedShare`             |
| `reach = forwarded × trafficShare`, zero when `carries` excludes the request class; fan-out not included | reach is the probability a request takes the path; a request fanning to 150 calls took the path once | `edge.ts` `getEdgeReach`                  |
| `contribution = served × forwarded × fanout × trafficShare × (1 − openShare)`, one function              | three copies of the product had drifted — an edge off a cache once reported ten times its real load  | `edge.ts` `getEdgeBaseRps`                |
| A breaker's `openShare` removes load before retries and is asserted, never derived                       | a rejected call never attempts; deriving it needs a clock (invariant 1)                              | `design.ts`, `edge.ts`                    |
| `trafficShare` absent is 1, not an even split                                                            | every order writes the ledger and calls payments; a split would be a claim nobody made               | `docs/roadmaps/45-an-edge-you-can-aim.md` |

An edge gives one figure weighted by attempts, and a breakdown for each request class. Reads and writes through a cache can differ.

**Every edge leaving a cache carries misses only.** `Edge.from` can name a port, and
`cdn.yaml` declares an out port `misses`, but the solver does not read the port
(`getForwardedShare`). So an async edge from a cache to a metrics stream sees `1 − hitRate` of
the traffic — 300 rps of 2,000 in the audit's reproduction.

### 3.2 Failure

| Choice                                                                                                                                              | Reason                                                                                                                                                                       | Where                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Independent failures combine as `1 − Π(1 − r)`                                                                                                      | a shedding node is usually also slow, so this slightly overstates; safe direction, named                                                                                     | `edge.ts` `combineErrorRates`    |
| A timeout fires at `P(X > T − rtt)` on the target's fitted pair                                                                                     | exact for a constant round trip; a log-normal refitted to a shifted pair is a different distribution                                                                         | `edge.ts` `getEdgeTimeoutRate`   |
| `timeoutMs` absent or `≤ 0` is "waits forever", for the solver and for the rules                                                                    | a real configuration, not a missing value (invariant 6)                                                                                                                      | `getTimeoutMs`                   |
| Edge failure = timeout **or** the target already failed                                                                                             | `f + (1 − f) t` is exactly "downstream errors return before the timer, survivors race it"                                                                                    | `edge.ts` `getEdgeErrorRate`     |
| A node's own failure = base error rate **or** shed rate                                                                                             | shedding is an observable refusal                                                                                                                                            | `walk.ts`                        |
| Fan-out multiplies failure, `1 − (1 − r)^N`                                                                                                         | a request needing N responses fails if any one does; into a full target this reads up to 24 points high (§8 item 36)                                                         | `edge.ts` `getFanoutErrorRate`   |
| A residual is weighted by reach before it reaches the caller                                                                                        | law of total probability; this is what stops a dead store failing the 85% of reads its cache never sent there                                                                | `walk.ts`                        |
| `stale-cache` and `default-value` zero the residual; `fail` moves only the wait                                                                     | a fallback response is a response; what is not modelled is whether it is any good, and `toModelLimits` says so                                                               | `edge.ts` `attenuateResidual`    |
| Unawaited async failure never reaches the caller                                                                                                    | fire-and-forget succeeds from the caller's side                                                                                                                              | `design-index.ts` `awaitedEdges` |
| An edge's `errorRate` is the share of its calls that fail, `1 − (1 − b)(1 − r)`: `b` is the breaker's open share and `r` the residual after retries | it is the expression that the walk charges to the caller, kept for each edge. It is read before the fallback, because a fallback answers in place of a call that failed      | `edge.ts` `getCallErrors`        |
| That figure has three parts: refused by the breaker `b`, failed at the target `(1 − b) r e / p`, and timed out `(1 − b) r (1 − e) t / p`            | a last attempt fails as one attempt does. An attempt that fails at the target and also reaches its timeout counts at the target, because a target that sheds answers at once | `edge.ts` `getCallErrors`        |
| With no breaker, no timeout and at most one attempt, the edge's figure is the target's rate for the request class, as it is                         | the working can then say that nothing on the edge changes the failure, and the two figures are equal to the bit                                                              | `edge.ts` `getCallErrors`        |
| The edge's figure blends its request classes by the calls that each offers                                                                          | it is a share of calls. `timeoutRate` is a share of attempts, so it blends by attempts                                                                                       | `edge.ts` `getCallWeightedMean`  |

The row on unawaited async failure has a consequence. A broker that sheds half of its publishes
leaves the headline at the base error rate. The face of the broker shows the loss, and the rule
`async.silent-loss` names it (§7).

### 3.3 Retries

| Choice                                                                                                     | Reason                                                                                                             | Where                            |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Expected attempts are the geometric series `(1 − p^N)/(1 − p)`, bounded by `attempts`                      | a single edge cannot run away alone; a runaway needs a cycle                                                       | `edge.ts` `getAmplification`     |
| The residual is `p^N` — what still fails once every attempt is spent                                       | this is the line that makes cascading failure emergent                                                             | `edge.ts` `getResidualErrorRate` |
| A `budgetShare` splits the population: a fraction `f = budgetShare / (m − 1)` retries fully, the rest once | the practice — a client stops retrying past the ratio; it bounds resilience as well as load, so it is a real trade | `edge.ts` `getRetriedShare`      |
| Retries re-enter as **offered load on the target**, async edges included                                   | "I tried, it didn't land, I try again"; a producer retrying a failed publish is real load                          | `graph.ts` `advanceIteration`    |
| Per edge, per request class                                                                                | what the schema can say; the fleet-wide practice diverges where a target has several callers                       | `edge.ts`                        |

`budgetShare: 0` stops all retries. No budget, or a budget that the failure rate does not reach, refuses no retry.

Retries cost the **target's** capacity and never the source's own served rate — the extra
attempts add to what the caller sends, not to what it serves. Unstated until now. Retries also
have **no time dimension**: no backoff delay, so a retried wait is a pure sum of attempt
durations, and `toModelLimits` declares that backoff and jitter carry no base delay.

### 3.4 The wait

| Choice                                                                                                                                 | Reason                                                                                                                                                      | Where                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| The slowest synchronous child sets the wait, per quantile — `max`, not sum                                                             | parallel calls                                                                                                                                              | `walk.ts` `getLongestWaitMs`                               |
| A child holds a quantile only when `reach > 1 − q`                                                                                     | the q-quantile of a mixture cannot live on a path fewer than 1 − q of requests take; behind an 85% cache the store is in the p99 and out of the p50         | `walk.ts` `walkDownstream`                                 |
| Fan-out widens the wait to the slowest of N — and each of the N is retried on its own                                                  | `P(max ≤ t) = P(single ≤ t)^N`, so one call is read at `q^(1/N)`; load and failure already retried per call, and the wait was the axis that did not         | `edge.ts` `getEdgeWaitMs`, `lognormal.ts` `maxOfN`         |
| A timed-out attempt costs `T`, not the target's latency; the wire is inside `T`                                                        | truncation caps every quantile; a call that spent its budget crossing an ocean waited T                                                                     | `edge.ts` `getEdgeWaitMs`                                  |
| A retried wait is the quantile of a **mixture over attempt counts** of per-count sums, each sum moment-matched to a log-normal         | mean × quantile was 39% high with no timeout and 22% low with a tight one; one log-normal for the whole thing was worse than either; measured 8% → 2% error | `retry-wait.ts`                                            |
| A breaker's rejected share shifts the quantile to `(q − f)/(1 − f)`; a budget and a `fail` fallback are populations inside the mixture | each changes WHO waits, not how long; scaling a quantile by a population fraction is the mean-times-quantile error the mixture exists to remove             | `edge.ts` `getEdgeWaitMs`, `retry-wait.ts` `getAttemptLaw` |

**That last row was the mean-times-quantile error the mixture exists to remove, reintroduced one
line after it, and it is fixed as of 2026-09-01.** A breaker at `openShare: 0.5` returned half
the p99; the p99 of a population half of which waits nothing is the 98th percentile of the other
half, about 85% of it. Measured against a mixture of 400,000 draws, the old form was 41% low on a
breaker, 41% low on a `fail` fallback and 9% low on a budget. The new form is within 0.7% at both
tracks on every case, including a breaker and a retry policy together.

One reading is worth stating because it looks like an error and is not. At a quantile exactly equal
to the rejected share, the model returns zero and a simulation returns a hair above it. The
quantile function of a mixture with an atom is a step there, and `inf{x : F(x) ≥ q}` is the
standard convention — half the callers waited nothing, so the median did.

**The mixture is inverted by a safeguarded Newton search inside a fixed bracket, to a tolerance
set by what sits underneath it.** The bracket is `attempts × T` with a timeout, or four times the
summed per-attempt reach without one; the tolerance is that bracket over 2²⁰, a few microseconds
on a bracket of seconds, and at most the upper end of the current bracket over 2²⁰, so a timeout far
above the wait does not make the stop coarser than the wait. The mixture is a sum of `normalCdf` evaluations whose own error is
7.5 × 10⁻⁸, and latency is read at a tenth of a millisecond, so a finer answer is precision the
model never had. The search ends only where the level is within 10⁻³ of the wanted one too, because on
a narrow component a step can be small where the level is far _(2026-12-27)_. A Newton step is taken wherever it lands inside the bracket and at least halves the
previous step, and the bracket is bisected otherwise — so on a staircase, where every component is
a point mass and the density is zero, the search IS the bisection, and it reads `F ≥ q` as the high
side so that it lands on `inf{x : F(x) ≥ q}`, the left edge of the tread, which is the quantile
convention a mixture with atoms takes. It was thirty-two plain halvings until 2026-09-03, then
twenty, then this: Newton lands within 5 × 10⁻⁶% of where thirty-two halvings landed on every
settled figure in the corpus and the bench trees, at under half the cost, and no test pin changed.
The search starts from the heaviest component's own quantile rather than the bracket's midpoint,
one inverse normal, which is inside a real lobe of the mixture: two iterations where there were
eight, five where there were nine in a storm, and within 2 × 10⁻⁹% of the midpoint start on the
corpus. A log-normal moment-matched to the whole mixture was measured as the alternative and
declined — a shade faster when the mixture is unimodal, and in a storm it lands between the two
lobes, the same failure the estimator recorded when it tried one log-normal for the lot.
Two consequences are deliberate rather than defects: sibling edges whose waits differ by less than
the tolerance can tie or untie, and a tie marks both as setting the caller's wait; and a solve that
never settles reports a last pass that any change to the trajectory rewrites, which the issue
beside it already says. `docs/evidence/scope-solver-performance.md`

Two more, stated here because they are stated nowhere else. The reach gate is a **step**: a `trafficShare`
moving from 0.49 to 0.51 moves a four-node design's headline p50 from 15ms to 27ms.

And **fan-out is retried per call**, which it was not until 2026-09-01. The wait widened the target
pair to the slowest of N first and retried that, so one attempt was a whole batch — while load and
failure had always retried each of the N independently. Measured against a simulation of the
per-call process the batch reading ran p50 −14% and p99 +12%; the per-call form holds within 1.2%
at every case tried, fan-out 8 included. Nothing in the corpus moved, because its one fanned-out
retried edge runs at a base error rate of 0.01% where the two forms agree to the first decimal —
which is why the guard is a reconstruction of the old form rather than a pinned number.

The headline wait of an edge and its critical-path flag come from one request class, the worst, so the two
cannot disagree.

### 3.5 The distribution everything is read from

One log-normal fitted through exactly the two quantiles the walk carries, `σ = ln(p99/p50) /
z₉₉`, and every question about the shape between and beyond them — the p95, the mean, a
timeout's firing rate, the slowest of N — is answered from it rather than by a different
assumption per call site. `lognormal.ts`. The registry's own pairs are why one constant could
not substitute: 45/12, 18/3 and 4/1 are three tail shapes.

A pair with no p50 keeps an exponential tail calibrated so p99 means 1%. **A zero-width pair
(`p50 = p99`) is a point mass to `toMean`, `maxOfN`, `interpolateP95` and
`getServiceVariability`, and — until 2026-09-03 — an exponential with a median 6.6× below the
stated one to `exceedance`**, the one reader that decides timeouts. A service that always takes
10ms was reported timing out 2.5% at T = 8ms and 50% at T = 1.5ms, where the true figures are
100% and 100%.

**It erred in the unsafe direction**, which §2.3's "first number" claim should have said and did
not. Fewer timeouts than the truth means less failure, therefore fewer retries, therefore a
system reported healthier than it is — and the reader that decides this feeds `getEdgeTimeoutRate`.
The audit had it right at E2, "medium, unsafe below T = p99".
`docs/evidence/scope-literature-assessment.md` §2b.

**Fixed as a very tight log-normal rather than as a point mass.** The pair is read as stating a
p99/p50 of 1.05, which is the transition band by construction: the rate is flat at 1 below
`p50 / 1.05`, flat at 0 above `p50 × 1.05`, and 1% at the ratio itself. That band is narrower
than the latency change between two rungs of the traffic sweep, so a user sees the step a
deterministic service actually has — what the distribution buys over a point mass is not a
gentler curve but CONTINUITY, and `exceedance` feeds a fixed point that a jump could straddle
without settling. It moves nothing in the registry corpus: `realtime-server` is the only
component declaring a zero-width pair, and no shipped scenario contains one.
`docs/evidence/scope-simulation-audit.md` E2.

### 3.6 Async and awaited

An `async` edge is off the caller's clock and off its failure; `awaited: true` puts it on both
exactly as if it were `sync`, by widening the set of edges the walk recurses into and nothing
else. `docs/roadmaps/07-async-latency-semantics.md`. Both receive load, retries included.

`realtime.held-connection-sync` matches `awaited: true`, not `mode: sync`, because an awaited async
edge also charges the whole session to the caller.

### 3.7 The working of an edge's figures

Each figure on an edge has a `Derivation` in `EdgeState.derivations`, as a node's utilisation
has. The engine selects the form, so the app does not compare two figures to find it.

| Figure             | Forms                                                                                                                                                                                                                                                                                                                                                        | Where                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `baseRps`          | `served × forwardedShare × fanout × trafficShare × (1 − breakerOpenShare)`, without each factor that is 1. When the request classes differ in a factor, the sum of the request classes                                                                                                                                                                       | `edge-derivation.ts` `deriveCarries` |
| `amplification`    | `attempted / carries`. With no calls, `1`                                                                                                                                                                                                                                                                                                                    | `deriveAmplification`                |
| `errorRate`        | `targetErrorRate` when nothing on the edge changes a failure (§3.2). Otherwise the sum of its parts, with a part only where the edge declares what makes it                                                                                                                                                                                                  | `deriveErrorRate`                    |
| `callerWaitMs.p99` | `min(network + targetWait, timeout)` when no retry is live and there is no `fail` fallback. `targetWait` is the target's quantile that the solver reads for the fan-out and the breaker. At a fan-out of 1, the breaker does not move it (§8 item 56). Otherwise the inputs that the solver inverts numerically (§3.4), because that wait has no closed form | `deriveCallerWaitP99`                |

The caller wait is the wait of the request class that sets it. Each form gives its figure from
its own terms, to rounding, and `tests/simulation/derivation-arithmetic.test.ts` checks this on each starter.

---

## 4. Propagation and the fixed point

| Choice                                                                                                                             | Reason                                                                                                                                                                                                                                   | Where                                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| The iterated state is offered load alone; everything else is derived per round                                                     | keeps the fixed point well-defined and determinism trivial                                                                                                                                                                               | `graph.ts`, `docs/roadmaps/02-retries.md` |
| Iterate rather than sweep topologically                                                                                            | nothing stops a user drawing a cycle; a design that does not settle is an issue, not an error                                                                                                                                            | `graph.ts`                                |
| `served = offered × min(1, effectiveRps × shedAbove / offered)`, proportional across request classes                               | a shedder refuses before saturation; choosing which request class to drop is a feature nobody has built                                                                                                                                  | `design-index.ts` `getThroughputShare`    |
| `queueCapacity` is absent from loss                                                                                                | M/M/1/K: below saturation a queue blocks nothing at any depth, above it the blocked fraction is `1 − 1/ρ` at any depth — loss belongs to the ceiling, wait to the queue                                                                  | `design-index.ts`                         |
| Each node has its own α. It is off (α = 1) until a sign flip in a request class of the node; then 0.5, halving to 0.125            | the map is not monotone (the text below this table), so a request class can flip between rounds; the damped eigenvalue `1 + α(λ − 1)` maps period-2 to zero at α = 0.5. A flip at one end of a large design does not slow the rest of it | `graph.ts`, `docs/roadmaps/02-retries.md` |
| Convergence: relative ε = 1e-4 per node per request class, floor 0.001 rps, on the undamped residual                               | crosses the old flat 0.5 rps at exactly 5,000 rps; the residual keeps ε meaning the same damped or not                                                                                                                                   | `graph.ts` `hasConverged`                 |
| `MAX_ITERATIONS = 64`                                                                                                              | depth plus a geometric tail                                                                                                                                                                                                              | `graph.ts`                                |
| A cycle's latency iterates: a re-entry reads last round's downstream terms                                                         | seeding zero under-reported latency, therefore timeouts, therefore retries, in exactly the topology most likely to storm                                                                                                                 | `walk.ts` `CycleSeed`                     |
| Latency has its own settle test, only on cycle nodes                                                                               | elsewhere latency is a pure function of load; asking everywhere changes iteration counts on every shipped design                                                                                                                         | `graph.ts` `hasLatencyConverged`          |
| Not settled at the cap: a flip in any round → oscillating; Δ/total > 1% → diverging; else unfinished                               | damping eases after a calm round, so α at the cap does not say whether the solve flipped                                                                                                                                                 | `graph.ts`                                |
| At the cap with no load that grows, close only where each load, p50, p99 and error share moved by 1% or less in the last 16 rounds | a solve that flipped can be close, and a solve that did not flip can move by 30%. The status does not tell the two apart                                                                                                                 | `last-iterations.ts`                      |
| An unsettled cycle's final walk is seeded with nothing, and so is one whose wait is above 64 laps                                  | seeds at the cap are a multiple of the cap, not an answer                                                                                                                                                                                | `graph.ts`                                |

At ρ = 1 a shedder with a threshold of 0.95 loses 5% of the load, and one with 0.9 loses 10%. M/M/1/K loses 0.2%. This error is in the safe direction for the
served rate. It is in the unsafe direction for a caller whose pool waits on the node. The refused
share makes the hold of that caller short, so its latency is low (§8 item 40).

**The fixed point today.** The solve iterates a map from the least state (`graph.ts`). Four facts
about that map decide what the iteration finds.

- **The map is not monotone.** Autoscaling (Phase 46) makes `effectiveRps` a `ceil` step function
  of offered load. More capacity gives fewer timeouts and fewer retries, so the load that the next
  round offers can fall where the load passes a step. A full thread pool also makes the map
  decrease: where a pool is full, more load downstream gives less served upstream.
- **A fixed point does not always exist.** Tarski's theorem gives a least fixed point only to a map
  that does not decrease, so it does not apply here. Item 30 of §8 is a design where the map jumps
  across the diagonal at a step, so no load is a fixed point. Item 32 is a second case: two
  readings of one hold differ across a step.
- **A fixed point is not always the only one.** An App Server calls an SQL Store with 3 attempts
  and a 40 ms timeout. From 1,400 rps to 3,400 rps, the map has a second steady state where each
  call uses its 3 attempts. The solve starts at the least state and reports only the first. A
  simulation with a clock goes to the second state after a stall of 2 s, and it stays there
  (`docs/evidence/scope-model-trust.md` T7). The recovery figure below reports it.
- **Nothing proves that the iteration converges.** Kleene iteration from the least state reaches
  the least fixed point only if the map is Scott-continuous. Fifteen hundred solves across two
  adversarial shapes all settled within eleven iterations. They are a mitigation, not a proof.
  Other designs do not settle: 75 of the 23,520 solves of `one-edit-sweep.ts` (§8 item 26).

**What the solve does at a step.** Where the map jumps across the diagonal, the solve keeps the
larger fleet and solves once more (`settleInPasses` in `graph.ts`). A scaler with a lower
threshold to scale in does the same. The solve tries first the floors of the fleets that no other
floored fleet sends load to. A fleet below such a fleet rises and falls with it.

Where two readings of one hold differ across a step, the solve takes a last pass. A band of rates
that narrow can fall between two steps of 0.02. While the ceilings of the pools appear, the first
rounds can flip. The damping eases again after one calm round (`CALM_ROUNDS_TO_EASE` in
`graph.ts`).

`docs/evidence/scope-literature-assessment.md` §2a records how this position came to be, and the
claims that it replaced.

**Callers that share a store wait in one queue** _(Phase 56, step 2)_. The round finds the
ceilings of the callers one at a time. So the first caller of a store took its step, and the next
caller got what was left. Now two or more callers with a thread pool can share a node at its
step. There, each call waits the same time `w` in its queue. Each caller serves
`min(ask, threads ÷ (hold + calls × w))`, and `w` puts the load of the step on the node.

The wait cannot pass the wait of the full queue, which is its drain time and the wait for a free
thread. A caller that the shared wait does not hold back still waits in the queue. So the walk
adds `w` to each of its calls to the node, the step wait, except where it already reads the queue
as full. Two full pools that share one store then serve 0.07% below the exact rates of §9.4.
`shared-wait.ts`.

At that limit the pass has no wait to find. It gives each caller its threads over its hold and the
limit, and the ceiling search answers the same question for each caller. The two read the hold at
different loads, so a solve can end `oscillating` there. That solve takes a last pass from its
start, where a caller that the full node holds back keeps the ceiling of its search. The pass
stays only if it settles. Item 32 of §8.

**The recovery figure** _(Phase 56, step 6)_. Each rung below the first break gets a second
solve, from a storm: each node starts at the load where each retried call spends each attempt that
its budget allows. In a design with a wait cycle, it starts at 20 times its calm load. A rung
recovers where the board shows no storm warning: the error rate of the storm solve is less than 0.2
above that of the calm solve. Until 2026-12-26, a rung recovered where both solves settled and the
storm offered each node its calm load within 1%. No example, starter or bench tree moved. At the
first rung that does not recover, the ladder searches the steps of the slider below it, as for a
break.

The headroom panel then says "Recovers from a storm up to 3×", and a mark on the slider shows the
level. Where no level recovers, it says "Does not recover from a storm at any traffic." The
figure does not report a level above the first failure that recovers again. The solve offers each
node its load whatever happens to the requests, so the figure assumes clients that do not wait for
an answer. `traffic-sweep.ts` `readLadder`.

**The board shows a retry storm** _(2026-12-26)_. A design with a retried call can have two steady
states: the calm state and a storm that its own retries hold. `solveWithRetryStorm`
(`solver/retry-storm.ts`) gives the figures that each surface shows. First it solves from the calm
start and reads the onset share there. That is the share of the tries of the likeliest retried call
that wait long enough for their retries to fill the target alone. Then it solves from a storm, and
`readRetryStormState` reads the state:

| State              | Condition                                                | What the result shows                                                |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------------- |
| `calm`             | the storm solve fails less than 0.2 more of the requests | the calm figures                                                     |
| `retry-storm`      | a gap of 0.2 or more, and a share of 10⁻⁴ or more        | the storm figures. The rule `retry.storm` fires                      |
| `fails-in-a-burst` | a gap of 0.2 or more, and a share of less than 10⁻⁴      | the calm figures. The rule `retry.storm-can-start` warns on the call |

In a storm, the target of the call has the status `retry-storm`, and each figure of the system is
past the break. A target that keeps up in the calm state is `isHeldByStorm`. The rules about its
capacity do not fire on it, and it is in the "Also failing" line of the storm. A target over its
limit in the calm state has a cause of its own, so both issues stay. Where no call can leave the
calm state, a caller that needs no burst check gets the calm solve alone, with the state
`calm-or-burst`.

The ladder reads the state with the same function. Where the board shows a storm that breaks a node
below the first calm break, the break is there. The solver calls 234 designs a retry storm. In 20 of
them, a second event simulation, which is not in the repository, showed less than 1% failed requests
and no storm that lasts. The edge case is a timeout close to the time that the target needs to empty
its queue. Item 66 of §8.

**The cap classifies, and the message names a cause only where one exists** _(fixed)_. A
70-node acyclic chain reached the cap and named a node at 17% as over-capacity, because the
classifier accepted any positive score. `getDivergence` now names a node only at a utilisation of 1
or more, and the message names a cycle only where the load of one still grows. The calls of that
cycle can be async. The message says whether the cycle has a capacity limit. Item 6 of §8.

---

## 5. The headline

| Figure           | Definition                                                                | Reason                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `totalRps`       | sum of every entry rate                                                   |                                                                                                                                      |
| `p50`, `p99`     | max over **entry** nodes, each already a max over request classes         | the slowest path is what a caller waits for; a nightly batch at half a percent owns the tail on purpose — overstating a tail is safe |
| `p95`            | max over entry nodes of each request class's own fitted p95               | nothing states a p95; fitted per pair so the curve describes a path that exists                                                      |
| `byRequestClass` | per request class, its `p50` and `p99` at the entry nodes where it enters | the two maxima above can come from two request classes, and the header names one request class and shows its own pair (A28)          |
| `errorRate`      | entry-rate-weighted walked failure at entry nodes                         | replaced hop-weighted shedding that counted a request three times                                                                    |
| `availability`   | `1 − errorRate`                                                           |                                                                                                                                      |
| `costUnits`      | straight sum over nodes, every node once                                  | provisioned, not served; three weights are a published price, the rest a rule of thumb (§5.1)                                        |

**`p50` and `p99` are the latency of an answered request.** A refused request is charged the
same latency (§7, "A rejected-at-admission call is charged the served population's latency"), so
the two figures do not say how fast a refusal comes back. When the limit moves to a node with a
shorter queue, the headline falls while the errors rise. `ingest.write-path` shows it. At 3× the
thread pool of the Ingest API is full, and the p99 is 533 ms at 38% errors. At 4× the event store
is the limit, and the p99 is 191 ms at 52% errors. Read the latency beside the error rate.

The p50 and the p99 are maxed independently, so **the `p95` is fitted per (entry, request class) pair
and maxed after** — fitting one curve across those two maxima described no path, and gave
`feed.read-path` a p95 of 55.7ms between a 17ms median and a 91ms tail that no traffic walks.
Fixed 2026-09-03; it moves `system.p95` alone, on eleven of the corpus's settled figures, and no
scenario grades on it. `docs/evidence/scope-simulation-audit.md` P4.

**A node's own maximum is over the request classes that reach it.** The walk answers every (node,
request class) pair — a retry path or a cycle seed may need one nothing currently flows through — and
`NodeState.latencyP99Ms` took the maximum over all of them, so a request class `carries` keeps off a node
could own its figure. Harmless while every request class saw one service time at a node; the first
declared write time found it, with `feed.read-path`'s `authors` reporting the write's 64ms on a
store its writes never reach. The headline and its split read the arriving request classes now, and a
node nothing reaches keeps every request class so an idle card still shows a service time. Fixed
2026-09-03. `docs/evidence/scope-simulation-audit.md` §5 item 20.

**A node also publishes its median.** `NodeState.latencyP50Ms` is the p50 of the request class that
sets `latencyP99Ms`. So the two figures are the pair of one request type, and the pair covers the
same wait: own work, queueing and synchronous downstream work. The walk computed this median
before, and only the tail was in the state. A user compares the pair with the figures of a
dashboard (Phase 57, A59). The field moves no other figure. Added 2026-12-05.

### 5.1 What a cost weight rests on

`costUnits` is dimensionless and relative, with **one app server replica as the unit** — a
definition rather than a measurement. Three weights are the vendor's own arithmetic: an on-demand
hourly price over the app server's, at the same 2 vCPU machine size in us-east-1, read from the
bulk price list on 2026-09-03 and cited with that date.

| component    | weight | published price                      |
| ------------ | -----: | ------------------------------------ |
| `app-server` |    1.0 | EC2 m6i.large, $0.0960               |
| `sql-store`  |   1.85 | RDS db.m6i.large, $0.1780            |
| `cache`      |   1.65 | ElastiCache cache.m7g.large, $0.1580 |

**The other components cannot be sourced this way, and that is a fact about the products rather than
a backlog.** A CDN, a queue, an object store and a managed pub/sub are billed per request or per
gigabyte; there is no price for one replica of them because you do not rent one. Their weights are
a rule of thumb by necessity, they say so, and the inspector marks them.

What the vendor supplies is the price. **Which product a component represents is ours** — that a
SQL Store is a managed relational instance rather than a self-hosted one is an assumption about
how you deploy, and it is the whole of the judgement in these three figures.

A request class whose `source` names no node in the design is **dropped by `getEntryRates` and raises
`solve.request-class-source-missing`**. It used to be injected, dropped by propagation, and counted in
both denominators anyway — a phantom half of the traffic diluting availability to 0.95 on a design
where every real request succeeded. Deleting a node repoints no workload, so this is reachable by
ordinary use rather than by malformed input. `docs/evidence/scope-simulation-audit.md` P1.

A node or edge value keyed to a request class that the workload does not declare — a node's
`rateLimitRps`, a `carries` entry, or a `byRequestClass` key on `fanout`, `trafficShare`,
`timeoutMs` or `retry` — is **not read, and raises `solve.unknown-request-class`**. The solve uses
the mapping's `default` or the field's absent value instead, and a `carries` list that names only
such classes carries nothing. A change of the request classes on the board re-keys the edges, and
it divides a node's rate limit among the new classes by their entry rates, so the node admits the
same total (ADR-050). So the case comes from a file that was edited or merged by hand.

The **breaking point** (`traffic-sweep.ts`) is the first traffic level at which a node's status is
not `idle`, `healthy` or `failing`. Headroom does not stop at `failing` (§1.5). The ladder solves
the rungs `[1, 1.5, 2, 3, 4, 6, 8, 12, 16]`. Then it solves each step of 0.25× between the first
rung where a node gives way and the rung below it. A node that gives way between two rungs and
copes again at the upper rung does not show. Ties go to the higher utilisation. `queueing` fires
only when the thread pool is full (§1.5), so each status that it names is a limit. The
**critical path** follows `setsCallerWait.p99` from each workload source. It reads the p99 track
only, because the headline is a p99. A p50 path can be a different chain of calls. It starts at each workload
source, because every node flags its slowest call, and all the flags together make a forest, not a
path. A tie flags each edge with the worst wait, so the path can branch.

---

## 6. The workload

Not part of the design (invariant 4). Request classes are either a `share` of the traffic factor or
an absolute `rps` the factor never scales — turning up user traffic does not speed up a nightly
batch. A request class's `kind` says whether it writes; absent means read, which is what keeps every
workload authored before the field identical. A request class of kind `write` charges a write at
every store that it reaches, so there is no read-only hop on a write class. `payloadBytes` is declared, formatted, and read
by nothing in the solver, because no component states a bandwidth for it to drive. A rule reads
only the request classes with a declared rate above zero. The solver reads all of them, because a
zero rate charges nothing. The default workload has one request class, not a split into reads and
writes. A split that nobody chose is a decision, not a default.

The solve cache (`cache.ts`, 64 entries, outside the solver) keys on the canonical design with
text params stripped, the workload, the registry version and the traffic factor. The registry
snapshot in the key is empty, because the bundled registry is the one that the version names. The
workload keeps only what the solver reads (`toSolverWorkload`): the rate, and the id, source, rate
and kind of each request class. So a rename or a new colour of a request class is a hit. A node
with only a note keeps an empty `params` in the key. That costs one cache entry, not a solve for
each keystroke.

---

## 7. Limitations, all in one place

| Limitation                                                                               | Declared to the user | On the record before this document                           | Measured by                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No clock, no discrete events; a breaker cannot trip, open or recover                     | `toModelLimits`      | `CLAUDE.md`, `docs/roadmaps/07-async-latency-semantics.md`   | Nothing. The event simulation has no breaker                                                                                                                                                            |
| A fallback's staleness or correctness is not modelled                                    | `toModelLimits`      |                                                              | Nothing                                                                                                                                                                                                 |
| Backoff and jitter carry no delay                                                        | `toModelLimits`      |                                                              | Nothing. The event simulation also retries with no delay                                                                                                                                                |
| Unawaited async: no buffered backlog, lag or order. Consumer load is counted (§3.6)      | `toModelLimits`      |                                                              | Nothing. The event simulation has no consumer of a queue                                                                                                                                                |
| Shedding is proportional across request classes; no priority                             |                      | `design-index.ts`                                            | Nothing. The event simulation has one request class                                                                                                                                                     |
| Arrivals are Poisson (`Ca² = 1`), retries and fan-out included                           |                      | `node.ts`, scoping note §11                                  | `testbeds/bursty-arrivals.mjs`, for one node only (§2.1). A parallel fan-out of 10 into a target at 90% reads its p99 45% low, and 64% low at 95% (§8 item 50)                                          |
| Calls in sequence are read as parallel, and no edge can say that calls run in sequence   |                      | this document (§3.4)                                         | §9, `sequence-3`, `sequence-x10`. The p50 is 48% low for three calls and 74% low for ten (§8 item 17)                                                                                                   |
| Attempts are iid; a timing-out attempt is drawn from the served population               |                      | `retry-wait.ts`                                              | Nothing in §9 isolates it, because few attempts time out in `stall-with-budget`. A probe by hand reads the p99 14% to 20% low where the timeout fires. §8 item 46 has the size and the form of a repair |
| A rejected-at-admission call is charged the served population's latency on every attempt |                      | this document                                                | §9, `rate-limit-retried`. The p50 is 15% high and the p99 54% high                                                                                                                                      |
| The headline p99 is a maximum over request classes                                       |                      | `CLAUDE.md`, `solve.ts`                                      | Nothing in §9. With 0.1% of the traffic on a path of 2 s, the headline p50 is 2,012 ms, where 99.9% of the requests take 12 ms                                                                          |
| A cache absorbs reads only; every edge off a cache carries misses only                   |                      | `edge.ts`; the second half, this document                    | Nothing. The cache of the event simulation also absorbs reads only                                                                                                                                      |
| Unawaited async loss stays out of the headline — `async.silent-loss` names it instead    | a rule               | `edge.ts`; the rule, 2026-09-01                              | Nothing. The event simulation has no unawaited call                                                                                                                                                     |
| Range scans, replication lag, durability, eviction, consistency                          |                      | registry `caveats`                                           | Nothing                                                                                                                                                                                                 |
| Writes do not slow each other: no lock, past the charge of a write to each copy          |                      | the Phase 56 record, decided 2026-12-07                      | Nothing. The event simulation has no lock                                                                                                                                                               |
| Cost is a dimensionless weight; one user rate converts it                                |                      | `docs/roadmaps/05-fallbacks.md`                              | Nothing                                                                                                                                                                                                 |
| `queueCapacity` is read as two different queues                                          |                      | this document                                                | §9, `over-rate`. The p50 and the p99 are 1% low there                                                                                                                                                   |
| A rate limit has no burst: the board refuses each request above the rate                 |                      | this document (§1.8)                                         | §9, `rate-limit`. The board admits within 0.1%                                                                                                                                                          |
| A chain adds the quantiles of its nodes: exact only when a slow request is slow at each  |                      | `scope-model-trust.md` T6, kept 2026-12-06                   | §9, `chain`, `chain-correlated`                                                                                                                                                                         |
| Parallel calls to different targets wait for the slowest call, not the longest of them   |                      | this document (§3.4), found 2026-12-07                       | §9, `parallel-3`, `held-slots-parallel`                                                                                                                                                                 |
| A fleet is N independent queues, never a pooled one                                      |                      | this document                                                | The event simulation pools a fleet. Against it, App Server × 16 at 95% reads 31% high, and 4-server replicas × 16 read 373% to 417% high. Safe. One set of runs, not reproduced                         |
| The congestion factor is a mean ratio applied to two quantiles                           |                      | `walk.ts`, this document (§2.3)                              | §9, `control-1500`, `control-2400`, `control-2700`, and the table of §2.3                                                                                                                               |
| Requests come from clients that do not wait for an answer                                |                      | this document (§4)                                           | §9.6, `held-slots`, `held-slots-parallel`, `back-pressure`, `over-rate`, `stall`. Clients that wait get the answered rate of open arrivals within 1%, but not in `stall`. Their error share is lower    |
| A node's own time does not grow with its count of calls                                  |                      | `docs/evidence/scope-alibaba-traces.md` §9, found 2026-12-08 | `testbeds/alibaba/own-time.py`. In 92% of 66 production endpoints, a second call adds own time: a median of 0.5 ms on 2 ms                                                                              |
| A `parallelServers` of 50,000 (`realtime-server`) costs a 50,000-step recursion per call |                      | this document — 105ms for twenty solves, against 1ms         | Nothing. It is a cost in time, and not an error                                                                                                                                                         |

The last column gives what measures each limitation: rows of the error table in §9, another
instrument, or nothing. A phase that works in the area of an unmeasured limitation adds a design to
the event simulation. The product owner agreed this on 2026-12-06.

---

## 8. Known defects and open decisions

The audit that produced this document found the first of the defects below, and
`docs/evidence/scope-simulation-audit.md` reproduces each of those with numbers. Each later item
names the work that found it, and some of them are not reproduced.
The audit note also holds the options and the recommendation
for each one that moves a solver number. The standing rule is that a solver number move is
signed off before it lands. Of the 66 items, 30 have a repair, and the repair of item 12 was
declined. The other 35 are open. A review of the solver on 2026-12-21 added items 42 to 64, and
sized items 16, 21, 26 and 33 again. Items 21, 26, 33, 41 and 43 each have a repair for one of
their forms.

1. ~~Write cost reaches status only.~~ **Fixed** — §1.4.
2. ~~The drain plateau fires at the shed threshold.~~ **Fixed** — §2.4.
3. ~~Breaker, `fail` and budget scale a quantile by a population fraction.~~ **Fixed** — §3.4.
4. ~~`exceedance` reads a zero-width pair as an exponential.~~ **Fixed** — §3.5.
5. ~~A workload source outside the design dilutes availability.~~ **Fixed** — §5.
6. ~~The iteration cap misreports a deep acyclic design as a loop.~~ **Fixed** — §4.
7. ~~Fan-out is retried as a batch in the wait and per call in load and failure.~~ **Fixed** — §3.4.
8. ~~The card's queue figure is the thread-pool overflow while the latency carries the M/M/c queue.~~ **Fixed** — §1.6.
9. ~~`skewPenalty` is not the ratio it promises under write traffic.~~ **Fixed by definition** — §1.2. It is the capacity ratio, and the utilisation ratio only on read traffic.
10. ~~The skewed drain is fleet-sized.~~ **Fixed** — §2.4. Its other half, the write charge on
    the drain, landed with the corpus retune on 2026-09-03 — as the write's duration, and not
    the copies.
11. ~~The `queueing` word at 0.7.~~ **Fixed** — §1.5.
12. The p50 understated at wide parallelism — §2.3. Its repair was measured and declined (§4c of the audit): it is entangled with the variability floor and the two only move together.
13. ~~A node reads `shedding` while serving every request.~~ **Fixed** — §1.5. It was the one
    defect found by opening the board rather than by reading the code, and the only one of the
    thirteen whose repair moved nothing in the test suite.
14. ~~The headline `p95` is fitted across two request classes' maxima.~~ **Fixed** — §5. Listed last
    because it was `P4` rather than one of the thirteen: a presentation defect on a figure no
    surface in the app reads, which is why it survived 2,009 tests.
15. ~~A node's headline latency includes request classes that never reach it.~~ **Fixed** — §5. Not an
    observation of the audit: it was invisible until the first component declared a write time, because
    until then every request class saw one service time at a node and the maximum could not tell
    them apart. Found by the retune on 2026-09-03, and it survived 2,014 tests the same way.
16. A call that a share of the requests makes is read at the wrong quantile — §3.4. The p99 of
    all the requests is the p90 of the requests that make one call in ten, and the walk reads the
    p99 of the target. Behind a cache the p99 is 64% high. Phase 56, number pass.

    The walk adds a call to the p99 above a share of 1%, and to the p50 above a share of 50%. So
    the figures step at the two shares. Take a caller with own work of 12/45 ms, which calls a
    target of 40/120 ms. Against the event simulation, its p50 is 58% low at a share of 49%, and
    69% high at 51%. Its p50 is low at each share below 50%: the direction that is not safe.
    Sized on 2026-12-21.

    The mean hold of a thread pool had the same step at 50%, and the repair of 2026-12-27 removed
    it (item 21). The two quantiles of the latency stay as they are.

17. Calls in sequence are read as parallel — §3.4. The slowest call sets the wait, and no edge can
    say that calls run in sequence. For three calls in sequence the p50 is 48% low, and for ten
    calls 74% low: the direction that is not safe. Phase 56, number pass.
18. ~~A second steady state is not reported.~~ **Fixed** — §4, the recovery figure.
19. The stop rule ends a slow loop early — §4. It tests the change of one round, and near its
    limit a loop changes little in each round. `checkout.fan-out` at 6× reports the low end of a
    range that is 6% wide. Phase 56, number pass. The stop rule also lowers the p50 as the traffic
    increases. On `checkout.fan-out` the p50 falls by up to 4.9×10⁻⁵ relative, at five steps of
    0.05× from 5.8× to 10.85×. At each of the three steps that were traced, the solve takes one
    round more than at the factor below. Found on 2026-12-13, §10.3.
20. Parallel calls to different targets wait for the slowest call, and not for the longest of them
    — §3.4. The wait on three calls of the same service time is the wait on one call. The hold
    time of the caller is then too short. A full thread pool answers 26% more than the event
    simulation: the direction that is not safe. Found on 2026-12-07 with the thread pool ceiling
    of Phase 56. The number pass of Phase 56 repairs it, with the wait of a caller (step 5 of
    `docs/evidence/scope-model-trust.md`). For calls in parallel, that wait takes the longest call
    of each request, and not the slowest quantile.
21. A mean hold through a retried call comes from its p50 and its p99. Where half of the first
    attempts fail, the p50 moves to the next attempt and the hold jumps, but a true mean changes
    smoothly. A thread pool ceiling can stop on the jump. On `checkout.fan-out` from 8× to 16×
    the ledger refuses half of its calls. There the hold of orders changes by 18% within 0.02% of
    its rate. Found on 2026-12-07, and open: the repair needs a mean in the walk.

    ~~The same mean is wrong where a share of the requests makes a call.~~ **Fixed** — §1.7, on
    2026-12-27. The mean hold is now the mean over the sets of calls that a request can make, each
    set with its probability. Take a caller with 64 threads, which calls a target that always
    takes 1 s, at 1,500 rps:

    | Share that calls | Served before | Served now | Limit of the threads | Now over the limit |
    | ---------------: | ------------: | ---------: | -------------------: | -----------------: |
    |               2% |           844 |      1,500 |                1,500 |               1.00 |
    |              10% |           844 |        562 |                  553 |               1.02 |
    |              30% |           844 |        204 |                  201 |               1.02 |
    |              50% |           844 |        125 |                  123 |               1.01 |
    |              51% |            63 |        122 |                  120 |               1.02 |
    |             100% |            63 |         63 |                   62 |               1.02 |

    Before the repair the served rate was flat on each side of 50%, and it stepped there. From
    10% to 50% the pool served 1.5 to 6.9 times what its threads let through: the direction
    that is not safe.

    A second event simulation, which is not in the repository, checked the repair. A design
    holds where fewer than 1% of its requests fail, and it breaks where more than 5% fail. The
    last 3 rows are designs that no repair saw.

    | Designs                                                |  Cases | Board holds, simulation breaks | Board breaks, simulation holds |
    | ------------------------------------------------------ | -----: | -----------------------------: | -----------------------------: |
    | Random trees                                           |  9,000 |                     141 to 115 |                      108 to 87 |
    | One caller and one target, 7 kinds of target           | 10,080 |                       31 to 31 |                     214 to 210 |
    | One caller and one target, 5 kinds of call             |  5,040 |                       35 to 32 |                     107 to 137 |
    | Random trees, not seen                                 |  3,000 |                       46 to 36 |                       40 to 32 |
    | One caller and one target, 7 kinds of target, not seen |  3,360 |                         7 to 7 |                       82 to 80 |
    | One caller and one target, 5 kinds of call, not seen   |  1,680 |                        15 to 2 |                       21 to 31 |

    The 2 rows with 7 kinds of target were counted again on 2026-12-28, with a second try that goes
    back to the same shard.

    A design with no call for a share gives the same figures as before: 0 of 20,053 such cases
    moved.

22. The shared wait counts each call of a caller to the shared node, as if the calls run in
    sequence. Calls in parallel wait together, so for them the hold is too long and the ceiling
    is too low. That is the safe direction. No row measures it. Open.
23. A caller that the shared wait does not hold back gets the wait, which is a mean, on both of
    its quantiles. The wait in a queue has a spread. In `shared-store-narrow` the p50 of `b` is
    9% low, the direction that is not safe. Open.
24. ~~A thread pool with no more threads than servers refuses below its rate.~~ **Fixed** —
    §1.7, on 2026-12-09. The closed network counts the wait for a server inside the threads. In
    `narrow-pool` of §9.2 the board refuses nothing, and its p50 is 11% high. Before the repair it
    refused 4.6%, and its p50 was more than 5 seconds.
25. ~~A node with no queue shows no congestion.~~ **Fixed** — §2.1, on 2026-12-09. A shallow
    buffer is an M/M/c/K queue. In `short-queue` of §9.2 the board refuses 2.36 points more than
    the event simulation. Before the repair it refused nothing.
26. ~~A full target makes its caller refuse.~~ **Fixed for a call with one attempt** on 2026-12-09
    — §1.7. A call that the target refuses returns at once. So the hold of a caller counts that
    call at the wait of the other calls of the request. Take a caller with 64 threads, which
    calls a target that holds 54 requests and serves 200 rps. At 225 rps the board refuses
    nothing at the caller, and neither does the event simulation. The p50 is 299 ms on the board
    and 268 ms in the event simulation. Before the repair the board refused 2.0% there, at a p50
    of 576 ms, two times too high. At 300 rps the p50 is 306 ms on the board and 285 ms in the event simulation. On the
    synchronous path of `ingest.write-path` at 3×, the gateway refuses nothing now. These parts stay:
    - **A chain of three nodes.** A healthy node in the middle returns the refusals of the node
      below it at once. Its caller counts them at the wait of the middle node. Take
      `feed.read-path` with `authors` at a tenth of its rate. At 12× the CDN serves 25,386 of
      45,600 rps. The `edge` behind it is healthy and serves each of its 12,511 rps.
    - **A retried call.** The repair reads only a call with one attempt. A retried call counts each
      refusal at the wait of the target, as before.
    - **A retried call into a rate limit.** A 429 returns in one network round trip. The board
      charges each refused attempt at the wait of the requests that the limit admits. So the hold
      and the latency of the caller read high. On the Black Friday design at 8.25×, checkout reads
      a p50 of 619 ms against 435 ms at 1×. With one attempt it reads 432 ms, at the same 18.7%
      of errors. The row `rate-limit-retried` gives the error against the event simulation. The
      direction is safe. Phase 68 repairs it with the rest of item 26.
    - **The fixed point.** Of the 23,520 solves of `one-edit-sweep.ts`, 75 do not settle after the
      repair, and 49 did not before. 41 stay unsettled, 34 stop settling and 8 start to settle. Of
      the 34, 30 are the chain of three nodes. The other 4 are one node at a knee. Each of the 576
      solves of the starters as shipped settles. A random design of the same shape traced the
      cause on 2026-12-21. A CDN at its capacity flips between healthy and the full-queue plateau
      of §2.4 (`iteration-terms.ts`), inside a retry loop. That design has four nodes, no cycle
      and no scaler, and it oscillates at each level from 0.75× to 16×. The same CDN with no queue
      settles at each level. That trace comes from one run, and it is not reproduced.
    - **Two stated limits.** `feed.read-path` with `posts` at a tenth of its rate has two steady
      states. Up to 13.25× the board finds the state where `feed` has 11 replicas and the CDN is
      healthy. From 13.5× it finds the state that it found before the repair, where `feed` has 8
      replicas and the CDN refuses. The firehose of `ingest.write-path` at 16× now gets 93,120 rps
      and refuses 15%, at the wait of its full queue. The event simulation did not finish that run
      in ten minutes, so the two are not compared there. At 79,200 rps the two agree.

    A prototype reads the hold over the calls that each callee admits. It repairs the chain of
    three nodes, and it settles each of the 49 solves that did not settle before. It also stops
    377 solves from settling, `checkout.fan-out` as shipped among them. There `orders` has 13
    replicas, from 21.01× to 22.75×, and its retried call into `records` is at the rate of
    `records`. That is the second form of item 33. The prototype is kept outside the repository,
    and Phase 68 has it beside that form. Found on 2026-12-07.

27. A timeout behind a cache fires too little — §3.5. The wait of a cache has two modes, the hits
    and the misses. The walk carries one p50 and one p99, and reads the timeout rate from one
    log-normal through the two. Take a CDN with a hit rate of 0.9, in front of an origin at 200%
    of its rate, behind a timeout of 2,000 ms. The p50 of the origin is 3,198 ms, so each miss
    that it serves times out, which is 4.8% of the requests. The log-normal through the p50 and
    the p99 of the CDN, 1.0 ms and 3,237 ms, puts 1.4% above the timeout. The board times out
    1.4%. The board fails 6.6% of the requests and the event simulation 10.1%, the direction that
    is not safe. Found on 2026-12-07, and the second pass repairs it with item 16.
28. ~~A thread pool adds no wait below its ceiling.~~ **Fixed** — §1.7, on 2026-12-09. The p50
    of `pool-wait` in §9.2 agrees with the event simulation, where it was 25% low. The p99 near
    the limit of a pool has the error of item 35.
29. ~~The CLI and the board differ in the last bits.~~ **Fixed** — §10, on 2026-12-08. `Math.exp` and `Math.log` round
    differently in each engine. Node and Chromium differ too, although both run V8. `pow` and
    `sqrt` agree. The fixed point makes a difference of one bit as large as 2 × 10⁻⁹, relative.
    No status and no value that is not a number differs. The check has 75 inputs: each scenario
    of the corpus, and three bench trees at 13, 40 and 251 nodes, each at five traffic factors.
    The repair is one implementation of `exp` and `log` that uses only the four exact operations,
    so each engine computes the same bits. Found on 2026-12-08. **Decided on 2026-12-08:**
    correctly rounded `exp`, `log` and `pow`, by Ziv's method and written here. A lint rule
    forbids the built-in functions in the solver. The first decision, on the same day, was a port
    of fdlibm. It changed because V8 replaced fdlibm in May 2026. A port of a library that proves
    its rounding was the second choice, and a design of our own replaced it on the same day.
    The solver calls them in place of the built-in functions
    (`docs/evidence/scope-correctly-rounded.md`, §6). Where every edge of a large design retries,
    they add 21% to a solve. On the corpus they add −3% to +9%. Chromium 151 gives
    the correctly rounded `exp` and `log` for each of 20,000 inputs. Node 24 and Firefox 153 still
    run fdlibm, and differ from it for 10% of `exp` results and 2.5% of `log` results. All four
    engines give the same `pow` today, and none rounds it correctly: 24 of 20,000 results are one
    bit off. So the correctly rounded `pow` moves 0.1% of `pow` results in each engine. That is the known
    cost of one rule for all three functions. The repair moves each figure in its last
    bits. **It landed on 2026-12-08**, and `pnpm check:engines` finds no difference.
30. ~~A step of a scaler can leave a design with no steady state.~~ **Fixed** — §4, on 2026-12-08. Take an App Server that calls an SQL store. The App Server scales from 2 to 16 replicas, and the store from 1 to 8. Each call has a timeout of 40 ms and 3 attempts. At 2,700 rps, a load above 2,800 rps on the store adds a second replica. Below
    that load, timeouts add retries, so the next round offers the store more than its load.
    Above it, the second replica stops most of the retries, so the next round offers less. No
    load is then a fixed point. From about 2,670 to 2,750 rps the solve ran to its cap of 64 rounds and reported `oscillating`. It showed the figures of the round where it stopped. A scaler with no
    lower threshold to scale in also adds and removes the replica in turn. A scaler with one
    keeps the second replica. Found on 2026-12-08. **Decided on 2026-12-08:** the solve keeps the larger fleet, as a scaler with a lower threshold does. A solve that ends `oscillating` with a scaler that rose and then fell solves once more from where it stopped. The most replicas of that scaler in the last half of the pass are then its floor. The floor stays only if that pass settles. Only a solve that does not settle can change. **It landed on 2026-12-08.** The design settles with the store healthy on two replicas. A sweep at three timeouts from 0.3× to 4× settles all 58 solves that ended `oscillating`. Three solves still end `unfinished`: the load climbs slowly, with no step. A solve that oscillates for a different cause takes one pass of 64 rounds more and keeps its figures. Item 32 was one, and it has a last pass of its own. **The floor reads the last half of the pass from 2026-12-08.** As it landed, it read the full pass from the first rise of the scaler. The first rounds of a pass are the solve on its way to the step. In `checkout.fan-out` with the ledger at 4 replicas, the mailer rose and fell in the first half of the pass only. The floor gave it 7 or 8 replicas from 14.25×, where its load asks for 6. The change moves 160 solves of the one-edit sweep by 0.37% or less, and no status.
31. ~~A pool served more than its threads let through, where a node that it waits on sheds.~~ **Fixed** — §1.7, on 2026-12-08. Take `checkout.fan-out` with `orders` at 16 replicas and no scaler. Each solve settled. From 6.25× to 8×, `orders` served each request that it got, as much as 9,600 rps. The settled round gave it a mean hold of 368 to 501 ms. Its 2,048 threads let through 4,090 to 5,563 rps at that hold. The cause was a shortcut in `ceiling.ts`. Before a round searched for a ceiling, one walk at the highest loads of the round cleared each pool that kept up there. That walk gave each node the rate that its callers send as the rate that it serves. A store that sheds then served each call in that walk, so the walk had no failures and no retries. At 6.75× the walk of the round read a hold of 485 ms for `orders`, and the shortcut read 190 ms for it. The shortcut did not clear a node that waits on a node with a scaler. So with the scaler of the starter on `orders`, the round searched for the ceiling of the edge, and the shortcut cleared `orders`. The two did not agree, and the solve ended `oscillating` while no fleet moved. That was 7 of the 20 levels of `pool-on-a-scaler.ts`, from 6.25× to 8×. The larger fleet of item 30 did not settle them. This item first gave the scaler as the cause. The headroom reads the break of each node from its status at each level, and it does not read the outcome of the solve. So with the scaler, `orders` broke at 6.75× or at 7×, by the round where the solve stopped. Found on 2026-12-08. **Decided on 2026-12-08:** the shortcut goes, and each pool takes the search. **It landed on 2026-12-08.** `orders` now holds 7,206 rps from 6.25×, with the scaler and with none, and the headroom reads its break there. `one-edit-sweep.ts` gives the reach. It solves 189 designs, each one edit of a starter, at 96 traffic levels. Of 18,144 solves, 125 moved, all in `checkout.fan-out`, and no starter was one of them. Of those 125, 96 settled before and after on other figures, and 27 settle that did not. One does not settle that did, and one does not settle before or after. The same-figures snapshot and the sign-off harness did not move, and the bench trees solve 12% faster. Item 32 has the 69 solves of the sweep that do not settle.
32. ~~The pass that shares a full store between its callers left a design with no steady state.~~ **Fixed** — §1.7, on 2026-12-08. In `checkout.fan-out`, `orders` and `history` call the ledger, and `orders` calls `records` too. Where the ledger is full, a pass after the ceiling search gives its two callers one wait in its queue, and a rate each. That wait has a limit, the wait of the full queue. At the limit the pass has no wait to find, and it gives each caller its threads over its hold and the limit. That pass reads the hold of each caller at the loads of the round. The search reads it at the loads that the rate of the caller sends. Take the edge at 4 replicas at 22×, with no retry and no scaler on the mailer. With `records` below the load that fills its queue, the pass gives `orders` 14,389 rps, which fills that queue. With `records` above that load, the pass gives `orders` 7,791 rps, which does not fill it. The search closes at 8,886 rps in each round. So no load was a fixed point, as in item 30, and the solve ended `oscillating`. `one-edit-sweep.ts` had 69 solves of 18,144 that did not settle, all in `checkout.fan-out`. Of those 69, 66 have more replicas on the edge, from 21.25× to 24×. They settled where `records` has 4 replicas, and where the calls to `records` have no retry. Two more have `orders` at 8 replicas at 4.75×. One more has the ledger at 16 replicas at 4.25×, and it ends `unfinished`. Those three do not need `records`, and the mechanism of the last is not known. Each of the 69 settled where one of the two callers does not call the ledger. The mailer adds and removes a replica on the way, so the larger fleet of item 30 took its one pass more. The headroom read a break from these solves, as it did in item 31. Found on 2026-12-08. **Decided on 2026-12-08:** a solve that ends `oscillating` solves once more from its start. That applies where a full node that callers share held one of them back. In that last pass the caller keeps the ceiling of its search. The pass stays only if it settles, so only a solve that does not settle can change. **It landed on 2026-12-08.** Of the 69 solves, 68 settle, in 78 rounds or in 142 to 145. No solve that settled before moves. The one that stays is the solve that ends `unfinished`. The same rule in each solve was measured and not taken. It moves 2,914 settled solves of the sweep. A full shared node carries item 26 with the rule and with none. The record of Phase 56 has both.
33. A retried call into a pool at its limit keeps a state without the storm — §1.7. The ceiling
    search holds a caller back at the step where the pool of a node that it calls fills. The wait
    that holds it back is in its hold, and not in the wait of the call. So the timeout of the
    call does not fire on that wait. Take a caller with 3 attempts and a timeout of 57 ms on a
    node with 64 threads. The pool of that node lets 2,452 rps through. Above that rate the board
    answers 2,432 rps, and the event simulation answers nothing. The wait of the full queue there
    is 4 times the timeout. With 1 attempt, or with a retry budget of 0.1, the board answers
    nothing there too. Below the limit the board is `healthy` up to 99% of it. The event
    simulation leaves the healthy state from 88% of the limit with no stall, with open arrivals.
    The direction is not safe. Found on 2026-12-09, in `retried-pool.ts`. The product owner
    decided on the same day that the board reports the storm there. **This form is fixed** on 2026-12-09. A node that the search leaves with no ceiling now waits the drain of its full queue at the limit of its pool (§1.7). The defect has a second form, at a node at its
    rate. There the board keeps the state without the storm from 93% to 99% of the rate. The
    event simulation is in the storm from 93%. No repair of that form is ready.

    On 2026-12-21 the second form was found on the simplest design. A wide caller calls an App
    Server with 2 or 3 attempts. The timeout is 45 ms, the p99 of the target with no load. The
    board stays calm up to 91% or 92% of the rate. The event simulation goes into the storm with
    no stall. It does so in 0 of 5 seeds at 85%, and in 5 of 5 at 90%. At 86.5% it does so in 2
    or 3 of 5. At 90% the board answers 2,678 rps, and the event simulation 156 to 236 rps. With a
    timeout of 90 ms the board goes into the storm first, which is safe. The storm solve of the headroom
    panel agrees with the event simulation on where a stall recovers. So from 86% to 92% the panel
    says that the design does not recover, and the card reads healthy at the same levels. These
    figures come from one set of runs of the event simulation, and they are not reproduced.

    The repair of the first form has a side effect. A node can read `queueing` with a backlog
    while it serves each request that it gets. In 120,006 solves of random designs, 6,039 node
    solves do this, and the largest backlog is 808,262. That breaks the relation of §10.3 on a
    node that reads `queueing`. The tests check that relation on the starters only.

34. A rate that comes from the threads divides by the median — §1.1. Little's law takes the mean,
    and the work that a node holds is its served rate multiplied by the mean. So the threads of
    such a node fill below its rate. At the pair of the registry, the threads of Cold Storage
    fill at 97.6% of its rate. It sheds from 90%, so the status does not show. With a measured
    pair that is wider, the status is wrong. Take a store with 64 threads, where the median is
    2 s and the mean is 3.94 s for one request. It is `queueing` from 55% of its rate, and its
    latency does not change there. No starter has a node of this kind. Found on 2026-12-08, with
    a hand-made probe. The product owner decided on 2026-12-09 that the rate takes the mean,
    after the second pass. The move needs a sign-off of its own.
35. The p99 near the limit of a pool errs in both directions — §1.7. The p99 of the pool wait
    comes from an exponential tail, with a cap at the wait of a full queue. Against an event
    simulation with exponential work, the rise of the p99 is 61% high in `pool-wait` at 95% of
    its threads. It is 29% low in `narrow-pool-12` at 95% of its rate. In `pool-wait.ts` at 95%
    of the threads, the board gives 301 ms and the event simulation 179 ms. The rows of §9.2 have
    log-normal work. There `held-threads` is 56% high on the p50 and 53% high on the p99. The
    closed network takes the work as exponential, and the limit of the pool is 2% higher with
    log-normal work. `narrow-pool-fleet` is 49% high on the p99, and a part of that is the queue
    for each replica of §2.2. Found on 2026-12-09, in `wait-form.ts`. **Decided on 2026-12-09:**
    the repair lands with this error, and the error is measured again when item 20 is repaired.

    **The limit reads the measured spread, on 2026-12-21.** Take 12 threads at a rate of 800 rps,
    with 10 ms of own work and one call of 5 ms. Each row is a p99 over the p50, for both service
    times. The event simulation ran 5 seeds of 900 s.

    | p99 over p50 | Event simulation | Not measured, and before | Measured  |
    | ------------ | ---------------- | ------------------------ | --------- |
    | 1            | 800.0 rps        | 744.0 rps                | 800.0 rps |
    | 1.2          | 772.0 rps        | 742.7 rps                | 780.3 rps |
    | 1.5          | 748.9 rps        | 737.6 rps                | 751.8 rps |
    | 2            | 721.9 rps        | 725.2 rps                | 725.2 rps |
    | 3            | 700.2 rps        | 696.2 rps                | 696.2 rps |

    The limit at a ratio of 1.2 is 1.1% above the event simulation, which is the direction that is
    not safe. It is the worst of 20 cells: four shapes and five ratios. The product owner accepted
    it on 2026-12-21. A pool with 64 threads has at most 0.6%. A pair that is not measured keeps
    the limit for exponential work, up to 7.0% low.

    Below the limit, the wait for a thread reads the same spread. At 740 rps and a ratio of 1.2,
    the p99 was 710.9 ms and is 96.0 ms, against 89.4 ms in the event simulation. At a ratio of
    1.5 it was 717.6 ms and is 375.3 ms, against 238.7 ms. In 24 other pools and loads, each
    figure that moved is closer to the event simulation. The largest error in the direction that
    is not safe is 0.5% there, and 1.3% in the pool above.

    One figure moved the other way. In the 13-node bench tree at 10,000 rps, with a ratio of 1.5,
    the p50 of the first App Server was 24.7 ms and is 24.6 ms, against 25.4 ms. That is 3.2% low,
    of which 2.6 points were there before. The product owner accepted it on 2026-12-21.

    Past its shed threshold, a node keeps the wait for exponential work where that pool keeps up.
    The event simulation has no shed threshold, so nothing measures the shorter wait there. The
    errors of the p99 above stay open for a pair that is not measured.

36. A fan-out into a full target fails too often — §3.2. The board takes the refusals of the calls
    of one request as independent, `1 − (1 − r)^N`. Take a caller with 64 threads, which makes 3
    calls in parallel to a target that holds 54 requests and serves 200 rps. At 75 rps the board
    fails 29.8% of the requests, and the event simulation fails 16.6%. At 100 rps it is 70.4%
    against 46.5%. The cause is not traced. The direction is safe. Found on 2026-12-09, with a
    form of `full-target.ts` that makes 3 calls. Phase 68 has it, beside calls in parallel and in
    sequence. Open.
37. A full pool can name a waited-on call that does not fill it — §1.7. The waited-on call is the
    call with the largest attempted rate times mean wait, among the calls that hold the pool. Any
    such call is a candidate, so a full pool with a call always names one. Take one App Server with
    16 threads and a call across a 1 ms hop to a store with room. Its own work is 12 ms at the
    median and the call wait is 7 ms. With no call, the pool is full at the same rates. With the
    call, the card's "Waits on" row names the store, and `service.thread-pool-full` fires and
    blames the call. The row and the rule read one definition, so they agree. The rule gives the
    repairs that add threads first, and those are right here. Found on 2026-12-12, with a hand-made probe. **Decided on 2026-12-12:**
    a known limit. Open.
38. A fan-out into a rate limit misreads the load and the refusals — §1.8. The board reads a
    fan-out as N parallel calls. Each call is load on the target, and the refusals of the calls
    are independent. Take `sharedStoreRegime` at 4,000 rps, with 256 and 32 threads, and an App
    Server as the store with a limit of 1,000 rps. `a` calls the store once, and `b` calls it
    twice. Against the event simulation, the board answers 22% too few requests of `a` and 39% too
    few of `b`.

    In sequence, the event simulation stops a request at its first failed call. So `b` makes its
    second call only when the first call gets in. The store gets 4,361 rps, and the board gives it
    5,600. A call gets in 0.229 of the time, from `p = 1000 / (4000 + 1600p)`, and the board reads
    0.179. `a` answers 548 rps, and the board 428. `b` answers 84 rps, and the board 51.

    In parallel, the two calls of `b` arrive at the same time, and the load is the same on both
    sides. When the limit holds, the bucket fills one token at a time, so a pair of calls gets one
    token at most. The bucket then admits 25% of the arrivals: 1,000 of the 4,000 each second, where
    a pair is one arrival. `a` answers 597 rps, and the board 428. `b` answers 8 rps, and the
    board 51.

    The sequence form is the load half of T5 in §9, where the board has no call order. The
    parallel form is related to item 36. Phase 68 owns both. Found on 2026-12-14, with a probe by
    hand. Open.

    The proposed shape gives an edge a call order, with parallel calls where it is absent. A
    fan-out in sequence then puts `(1 − (1 − r)^N) / r` calls on its target for each request,
    where `r` is the failure of one call. Its errors stay `1 − (1 − r)^N`. No design moves until
    it states the order. On this design, the board then gives `a` +0.3% and `b` −0.1% against the
    event simulation. The parallel form depends on the depth of the bucket, and it has no shape
    yet.

39. A pool at a fixed rate lowers its p50 as the traffic increases — §1.7. Take a caller that is
    held at a rate that does not move. Its pool wait is a remainder: threads ÷ rate, less its own
    work and the mean wait of its calls. When the traffic increases, the mean wait of its calls
    increases, and the pool wait decreases by the same time. So the mean hold does not change.
    §10.3 has the bound on a fixed fleet.

    The p50 adds the pool wait in full, but it adds the wait of the calls at its median. The
    median increases less than the mean, so the p50 falls. In
    `tests/fixtures/complex/feed.design.yaml` from 15.65× to 16×, `edge` serves 59,940 rps at each
    factor. The p50 falls by 6.7×10⁻⁵ relative at each step of 0.05×. Found on 2026-12-14, with a
    probe by hand. Open.

40. A scaler step lowers the p99 of a pool on a full store, one replica early unless the store
    sheds at `shedAbove` — §1.7. Take
    `ingest.write-path`, where the pool of `ingest` waits on `events`, a NoSQL store with one
    replica. With 8, 9 or 10 replicas, the search holds `ingest` 0.1% below the rate where the
    queue of `events` fills. `ingest` then serves 12,359 rps at each factor from 2.5× to 6×. Its
    pool wait is the remainder of item 39, so it increases with the threads. The p99 is 481, 533
    and 584 ms with 8, 9 and 10 replicas.

    With 11 replicas, the store goes past its rate. Its refused calls return at once (item 26),
    so the hold falls and `ingest` serves 19,576 rps. The p99 is 473 ms there, and 191 ms with 12
    replicas, where the pool does not bind. So the Events p99 falls from 584 ms at 3.5× to 191 ms
    at 4×, while the error rate increases. The two states both fit at 11 replicas, and the search
    takes the higher rate. `calm` and `storm` agree.

    In `checkout.fan-out` the first state holds `orders` from 6× to 16×. Its scaler adds replicas
    at almost the same rate, so its p99 increases from 784 ms to 1,766 ms over that range.

    `back-pressure` in §9.2 is the first state, with a pool wait of 47% of the hold. The event
    simulation gives its p99 within 8%. Found on 2026-12-14, in a look at the production site.
    **Decided on 2026-12-14:** record it, and measure the change with the event simulation.

    **Measured on 2026-12-14.** The rows `pool-on-a-full-store-10` to `-12` of §9.2 put App Servers
    with 128 threads each in front of one `nosql-store`, at 175% of its rate. The fall is real, and the board makes it about one replica early:

    | Replicas | p99 of the board | p99 of the event simulation | Difference |
    | -------- | ---------------: | --------------------------: | ---------: |
    | ×10      |           580 ms |                      573 ms |        +1% |
    | ×11      |           453 ms |                      626 ms |       −28% |
    | ×12      |           168 ms |                      491 ms |       −66% |
    | ×13      |           166 ms |                      154 ms |        +7% |

    The event simulation goes through the same three states as the board. First the store is held
    at its rate. Then the store refuses calls and the pool is still full. Then the pool is free.
    Each change comes one replica later than on the board.

    At ×10 the pool wait is 83% of the hold, and the p99 agrees within 1%. Five seeds at ×10, ×11 and ×12 spread by less than 0.5%,
    and ×14, ×16 and ×20 give the figures of ×13.

    **Decided on 2026-12-14:** a repair comes after this record, traced and with its sweep, for
    sign-off.

    **Traced on 2026-12-14.** The early step comes from assumption 5 of §9.1, and not from the
    hold. Past its rate, the store of the board admits `shedAbove` of its rate, which is 10,800 of
    its 12,000 rps here. The pool of the caller reads the other 10% as refused at once (item 26).
    So its hold is short, its ceiling is high, and it passes the store early.

    The store of the event simulation has no shed threshold, so it admits all 12,000 rps of its
    rate. With `shedAbove` at 1 on the board, each step comes where the event simulation puts it:

    | Replicas | Board, `shedAbove` 0.9 | Board, `shedAbove` 1   | Event simulation       |
    | -------- | ---------------------- | ---------------------- | ---------------------- |
    | ×10      | 580 ms, held           | 624 ms, held           | 573 ms, held           |
    | ×11      | 453 ms, past the store | 677 ms, held           | 626 ms, held           |
    | ×12      | 168 ms, pool free      | 477 ms, past the store | 491 ms, past the store |
    | ×13      | 166 ms, pool free      | 169 ms, pool free      | 154 ms, pool free      |

    So the board is right for a store that sheds at its declared `shedAbove`. It is one replica
    early for a store that refuses only at its rate. A change that lets each node admit its full
    rate moved 19,208 of the 23,520 solves of the one-edit sweep. With it, 59 more solves did not
    settle. That is a change to the model, and not a repair of this item.

    **Decided on 2026-12-14, after the trace:** keep the shed band, and record this item as a
    consequence of assumption 5. The next step, after the opening, is a shed threshold in the
    event simulation, so that these rows test the board against its own declaration. Open.

41. A node that answers nothing still gives a p99 and a queue time — §1.5.

    A fixed fleet at zero replicas answers no requests, but it still gives a p99 and a queue time.
    The walk reads the wait of the requests that the node answers. There are none, so the figures
    are the times of a request with no wait. Take `records` in `checkout.fan-out` at zero
    replicas. It gets 10,800 rps and answers none. Its p99 is 18.0 ms, the same as with 2
    replicas.

    The UI shows a muted "—" for these figures (UI.md §8.12). A repair stops the solver output of
    them. That moves a solver number, so it needs a sign-off and a parity record.

    ~~A fleet with a scaler, declared at zero replicas, reads `down` while it answers.~~ **Fixed**,
    on 2026-12-25. The status read the replicas of the design, and the scaler runs others. At zero
    replicas, `orders` in `checkout.fan-out` runs 1 replica and answers all of its 1,200 rps at 40%
    utilisation. It read `down`, and it now reads `healthy`, as with 1 replica. A fleet of zero with
    no scaler still reads `down`. Found on 2026-12-21, in a look at the health card. The first half
    is open.

    Items 16 to 18, item 20 and item 23 have rows in the error table of §9. Item 19 comes from
    `docs/evidence/testbeds/model-trust/steady-states.ts`. Items 24 and 25 come from
    `docs/evidence/testbeds/concurrency-ceiling/narrow-pool.ts`. Items 26 and 28 come from
    `full-target.ts` and `pool-wait.ts` in the same folder, and item 27 comes from
    `docs/evidence/testbeds/timeout-behind-a-cache.ts`. The reach of item 26 comes from
    `item-26-reach.ts`, beside `full-target.ts`. Item 29 comes from `pnpm check:engines`, and
    `docs/evidence/testbeds/same-figures/math-functions.ts` finds the two functions. The chain
    error of T6 is not here: it errs high at the p99, and §7 states it as a kept assumption. Item 30 comes from `docs/evidence/testbeds/model-trust/autoscale-step.ts`, and item 31 comes
    from `pool-on-a-scaler.ts` and `one-edit-sweep.ts` in the same folder. Item 32 comes from
    `shared-store-step.ts`, beside them. Item 33 comes from `retried-pool.ts` in
    `docs/evidence/testbeds/concurrency-ceiling/`. Item 34 comes from the record of Phase 56,
    under "A derived rate divides by the median". Item 39 comes from a probe by hand. Item 40
    has the rows `pool-on-a-full-store-10` to `-12` in §9.2. Item 41 comes from a probe by hand.

Items 42 to 64 come from a review of the solver on 2026-12-21. It used probes by hand, probes of
the numeric kernels, 120,006 solves of random designs, and runs against the event simulation. The
probes and the prototypes are kept outside the repository.

42. ~~The storm start is below a real stall where the retries multiply by more than 20.~~ **Fixed**
    — §4, on 2026-12-21. The storm started each node at 20 times its calm load. The attempts
    multiply along a path: three retried edges with 3 attempts each give 27. Take client → a → b →
    c → d, with 3 attempts and a timeout of 100 ms on each of the last three edges. `d` holds
    23,000 rps, and no thread pool is full. In the event simulation, a stall of `d` for 2 s starts
    a storm that does not end: `a` answers 0 at 900, 1,000 and 1,100 rps, in 5 of 5 seeds. The
    storm solve gave `d` healthy, and the panel said "Recovers from a storm".

    Now a storm starts where each retried call spends each attempt that its budget allows. The
    solve gives `a` 0 rps at the three rates, with the load offered to `d` within 0.4% of the
    event simulation. With 2 attempts the chain recovers in both. A design with a wait cycle keeps
    the start at 20 times, because the one sweep needs an order of the callers. Item 65 is open.

43. Two callers that share a full pool do not get an even share of it — §1.7. A client sends half of
    its traffic to `a` and half to `b`, with 16 threads each. Both call `c`, with 8 threads. At 400
    rps, `a` serves 36 rps at a p50 of 14.5 s, and `b` serves 183 rps at a p50 of 2.9 s. In truth
    the split is even. The search gives the room to one caller first. The shared wait runs only where
    the step is the queue of a callee (`ceiling.ts`), and not where the step is the pool of a callee.
    A load balancer that sends traffic to two identical chains of a queue, two gateways and cold
    storage is the same family. One chain read healthy with a p50 of 17.9 ms, and its twin read
    `queueing` with a p50 of 15,327,353 ms. Found on 2026-12-21, with a probe by hand. Open.

    ~~The order of the nodes in the file decides which of the two gets the room.~~ **Fixed** — §0, on
    2026-12-25. A swap of `a` and `b` in `design.nodes` swapped the figures. The solve now reads the
    nodes and the edges in the order of their ids, as the solve key does. So each order of the file
    gives one answer, and the cache agrees with `solve()`. A change of an id can still change which
    caller pays. In 24,000 solves of 4,000 random designs, 453 depended on the order of the nodes,
    and none does now. The repair moved 143 of them: 4 of those stopped settling, and 5 started. No
    figure of a starter moved, except in its last bits.

44. ~~A full pool can serve up to 5.3% more than its limit.~~ **Fixed** — §1.7, on 2026-12-21.
    An App Server at a rate of 800, with a service time of 10 ms and 12 threads, called a service
    of 5 ms. Its limit is 744.03 rps. Above that it served 744.03 rps at some steps and 760 rps at
    others, so the served rate fell at 13 of 250 steps from 600 to 1,600 rps. The check for a pool
    with room read the plain hold, and the search read the hold of the closed network. The two now
    read one hold, and the pool serves 744.03 rps at each level above its limit. The event
    simulation serves 800 rps, so this figure is further from it than 760 was. Where the service
    times are measured, item 35 gives a limit of 800 rps.

45. ~~A timeout of 0 or less makes the wait 0 or less.~~ **Fixed** — §3.2, on 2026-12-25. §3.2 says
    that a caller with such a timeout waits forever, and the error rate agreed. The wait did not: it
    was the smaller of the wait and the timeout, so the call was free. Take an app server that calls
    one with 2 replicas, which serve 1,600 rps, with a timeout of 0. At 1,700 rps the p50 of the
    caller read 12 ms and its status was `healthy`. It now reads 1,596 ms and `queueing`, the
    figures with no timeout, to the bit. In 24,000 solves of 4,000 random designs, 863 change. 260 of
    them had a wait below 0, and none has now. One design stopped settling, at each of its six
    levels of traffic.

    The rules read such a timeout as a timeout until the same day. They now agree with the solver, so
    `retry.without-timeout` fires on it. The Timeout field of the inspector starts at 1, and an empty
    field is no timeout.

46. A retried call whose timeout fires reads its p99 14% to 20% low — §3.4. The wait of k attempts
    comes from k draws of one attempt (`retry-wait.ts`). In truth each of the k − 1 attempts that
    fail costs the timeout, and only the last attempt is a draw below the timeout. So the mean is
    right and the shape is not. Against a simulation of the calls:

    | Target p50 / p99       | Timeout | Attempts | p50, board / true | p99, board / true   |
    | ---------------------- | ------: | -------: | ----------------- | ------------------- |
    | 10 / 40 ms, network 2  |      15 |        5 | 13.3 / 12.0, +11% | 54.8 / 67.5, −19%   |
    | 10 / 40 ms             |      25 |        3 | 10.5 / 10.0, +5%  | 36.8 / 43.0, −14%   |
    | 10 / 20 ms             |      14 |        3 | 10.3 / 10.0, +3%  | 29.9 / 37.3, −20%   |
    | 50 / 400 ms, network 5 |     150 |        3 | 62.4 / 55.0, +14% | 267.6 / 333.9, −20% |

    The direction of the p99 is not safe. A repair finds each moment given the outcome of each
    attempt, and each of those moments is a closed form that the code has. It must split a
    failure into a timeout and a downstream error, and `getEdgeErrorRate` combines the two before
    the wait reads them. It moves each retried edge whose timeout fires, `checkout.fan-out`
    included. This sizes the row "Attempts are iid" of §7. Found on 2026-12-21, with a probe by
    hand. Open.

47. In a design with a cycle, a node more than 64 hops deep gets no load — §4. A design with a
    cycle does not use the sweep, so its load moves one hop in each round (`advanceIteration` in
    `graph.ts`). A chain of 80 nodes with one back edge stops at the cap of 64 rounds, and its last
    node gets 0 rps. The status says `diverging`, which does not describe it. The direction is not
    safe. Found on 2026-12-21, with a probe by hand. Open.

48. ~~A very long timeout makes a retried wait 0.~~ **Fixed** — §3.4, on 2026-12-21. A client
    called a vector store on one edge, with a timeout of 10⁹ ms and the `fail` fallback, and the
    p50 and the p99 read 0. The search stopped at a tolerance of the attempts times the timeout
    over 2²⁰, which was 954 ms there. Now the tolerance is also at most the upper end of the
    bracket over 2²⁰. In the event simulation, a timeout that cannot fire changes nothing: a front
    end in front of the vector store reads a p50 near 11.0 ms and a p99 near 61.1 ms at each
    timeout. The system figures of that design now read 10.998 ms and 60.997 ms at 10⁸ and
    10⁹ ms. Before, they read 1.0 ms, the front end's own time. No starter figure moved.

49. ~~A cycle with no timeout can show Infinity and NaN, under the wrong issue.~~ **Fixed** — §4,
    on 2026-12-25. Where the calls of a cycle multiply, each round multiplies its wait too. After 64
    rounds the system p99 was not finite, or it was millions of years. The only issue was about
    the load, because the solve looked for an endless wait only where the load settled. Now a cycle
    whose load did not settle gets a test of its own. A lap in each round adds at most one lap to the
    wait. So a wait above 64 laps grew faster, and nothing limits it. The solve then gives the wait
    of one lap and the issue "Synchronous cycle with no timeout". In 24,000 solves of 4,000 random
    designs, 108 change, and none of them settles before or after. 10 had a figure that was not
    finite, and none has now.

50. A parallel fan-out into a loaded target: the wait of the target reads up to 64% low — §2.1.
    The model takes the arrivals at each node as Poisson (`POISSON_ARRIVAL_VARIABILITY` in
    `node.ts`). The N calls of one request in a parallel fan-out arrive together. Take a target of
    42 servers with log-normal work of 12/45 ms, which gets the calls of a fan-out of N:

    | Fan-out | Load of the target | p50, board / event simulation | p99, board / event simulation |
    | ------: | -----------------: | ----------------------------- | ----------------------------- |
    |       1 |                90% | 13.15 / 13.01, +1%            | 49.3 / 46.2, +7%              |
    |       3 |                90% | 13.15 / 15.23, −14%           | 49.3 / 51.3, −4%              |
    |       3 |                95% | 15.75 / 19.63, −20%           | 59.1 / 69.0, −14%             |
    |      10 |                80% | 12.16 / 16.23, −25%           | 45.6 / 56.9, −20%             |
    |      10 |                90% | 13.15 / 22.43, −41%           | 49.3 / 89.7, −45%             |
    |      10 |                95% | 15.75 / 34.51, −54%           | 59.1 / 164.3, −64%            |

    A queue simulation that shares no code with the engine or with the event simulation gives
    the same figures. The p99 of the caller hides the error up to about 87% load, because a sum
    of quantiles reads high. Above that load the caller reads low too: 5% at 90% and 31% at 95%.
    The corpus has the shape: `orders` to `records` in `checkout.fan-out`, a fan-out of 3, and the
    fan-out of 150 in `timeline.fan-out`. The rule `fan-out.into-loaded-dependency` fires at 80%,
    and says nothing of the latency. The direction is not safe.

    A prototype gives the calls of a parallel fan-out of N an arrival variability of N in the
    Kingman term. It weights that term over the traffic into the target. For N = 3 the error is
    then −6% to +6%. For N = 10 it is half of the error of today. It is still low, because one
    mean ratio stretches both quantiles. A batch wider than the count of servers, 150 into 42, needs the
    form of a queue with batch arrivals. Found on 2026-12-21. Open.

51. The board rounds the count of servers to a whole number — §2.1. `getStretchFactor`
    (`node.ts`) does it. At 85% load the congestion factor is 6.67 at 1.49 servers and 3.60 at
    1.51 servers. So a service time 1% longer cuts the latency by 46%. At 2.49 and 2.51 servers the
    factor is 3.60 and 2.62. At 9.49 and 9.51 servers it is 1.41 and 1.35. A repair puts the wait
    ratio on a line between the two whole counts. It gives the same bits at a whole count. It is at
    or above the exact continuation, which is the safe side. It moves each node whose count is not
    whole. The change is less than 0.5% at 20 servers and more, and tens of percent below 3
    servers. Found on 2026-12-21, with a probe by hand. Open.

52. A pool of 1,025 threads reads lower than a pool of 1,024 threads near its limit — §1.7. A pool
    of more than 1,024 threads has no pool wait below its limit, as the table of §1.7 says. At
    the same share of the limit, 1,025 threads against 1,024 give:

    | Share of the limit |    p50 |    p99 |
    | -----------------: | -----: | -----: |
    |               0.95 | −0.09% | −0.10% |
    |               0.99 |  −4.3% | −10.1% |
    |              0.995 | −10.0% | −31.9% |
    |              0.999 | −37.8% | −74.7% |

    From 1,000 to 1,024 threads the figures are continuous. The direction is not safe. Found on
    2026-12-21, with one probe by hand. Not reproduced. Open.

53. The p99 falls by 1.3% where a pool reaches its limit — §1.7. One node reads a p99 of 5,778.9 ms
    at 90 rps, healthy at 99.5% of its limit of 90.48 rps. At 92 rps it reads `queueing` and a p99
    of 5,703.2 ms. Found on 2026-12-21, with one probe by hand. Not reproduced. Open.

54. The figures step between 64 and 65 places above the servers — §2.1. A node with 64 places or
    fewer above its servers is an M/M/c/K queue, and a node with more uses Erlang-C. The drain
    also changes, from the threads and the queue less the servers to the queue alone
    (`iteration-terms.ts`). For 8 servers and 40 threads, 65 places against 64 give:

    | Load |   p50 |    p99 | Refused    |
    | ---: | ----: | -----: | ---------- |
    | 0.95 | +9.7% | −16.3% | 0.163% → 0 |
    | 0.98 |  +30% | −35.2% | 0.687% → 0 |

    With threads equal to servers the figures are continuous. No shipped component can reach the
    step. It is a consequence of the row "`queueCapacity` is read as two different queues" of
    §7. Found on 2026-12-21, with one probe by hand. Not reproduced. Open.

55. Two defects that no design reaches today — §2.1 and §0. Above the rate, the bracket of the
    search for a shallow buffer is too narrow (`finite-queue.ts`). The wait ratio there reads 4%
    to 10% low. The full-queue branch takes that case today. A load near 10¹⁰⁰ times the capacity
    gives a drop share that is not a number. `input-bounds.ts` puts no bound on the rate of a
    workload. Found on 2026-12-21, by reading the code and with one probe of the
    kernel. Not reproduced. Open.

56. A circuit breaker's open share does not move the wait at one attempt — §3.4. With no live
    retry and a fan-out of 1, `maxOfN` (`lognormal.ts`) returns the value of the track. It does
    not return the quantile of the calls that the breaker lets through. Take a breaker open for 30%, on a
    target of 10/40 ms. The p50 reads 10 ms where it is 7.1 ms, and the p99 40 ms where it is 36.9
    ms. The direction is safe. Found on 2026-12-21, with a probe by hand. Open.

57. A retried wait can read above the longest wait that is possible — §3.4. The bracket of the
    attempts times the timeout is not a bound on each component of the mixture
    (`getMixtureAt` in `retry-wait.ts`). In 40 of 341 cases the wait reads above it. The worst
    reads 106 ms where each request ends by 30 ms. The direction is safe. Found on 2026-12-21,
    with one probe of the kernel. Not reproduced. Open.

58. A wide pair breaks the fit of a retried wait — §3.4. One log-normal through the sum of wide
    components fails as the pair widens. At a p99 of 100 times the p50, the p99 of the fit is
    −42% to +254% of the true p99. A target behind a cache has such a pair. The direction is
    both. Found on 2026-12-21, with one probe of the kernel. Not reproduced. Open.

59. ~~The search for the wait of a retried call can stop at the wrong place.~~ **Fixed** — §3.4, on
    2026-12-27. The search accepted a small Newton step. On a narrow component of the mixture a
    step can be small where the level is still far, so the search stopped before it. Now the level
    must be within 10⁻³ of the wanted one too. Of 60,000 waits of random calls against an exact
    search, 1,890 were off by more than 1%, and none is now. The largest error is now 0.006%. Most
    of the 1,890 have a p99 of at most 1.0001 times the p50. 78 have a wider pair, and those were
    off by up to 75%. The error went both ways.

    In 24,000 solves of 4,000 random designs, 662 settled solves change. 622 come closer to a solve
    with an exact search, 28 stay as far, and 12 go further away, by at most 0.04 percentage points.
    386 were more than 1% off, and 83 are now. No solve stops settling, and 6 of one design start to.
    The cause of the 83 is not known.

60. A client's backlog depends on the replicas of the client — §1.6. A client with 1 replica shows a
    backlog of 214.79, and the same client with 0 replicas shows 0. The bound is the queue times
    the replicas (`node-state.ts`). The figure is for display only. Found on 2026-12-21, with a
    probe by hand. Open.

61. ~~The issue for a solve that does not settle can name a node that is still.~~ **Fixed** — §4, on
    2026-12-25. It named the client, whose load moved 0% in each round, where the store behind it was
    at 358% of its rate. `getDivergence` (`graph.ts`) looks for the node that is the furthest above
    its rate, and it left out the write charge of §1.4. It now reads the utilisation that the node
    shows, so the issue names the store and gives "3.6× its capacity". In 24,000 solves of 4,000
    random designs, 22 name another node. No figure moves.

62. The log-normal shape reads the timeouts of a narrow target low, and the floor on `Cs²` hides it
    — §3.2. With one timeout and no retry, the timeout share of the board is right on a target of
    42 servers. On a target of 4 servers at 95% load it reads 78.6% against 50.0%, high, because
    the pair of the board is high. The same shape through the pair of the event simulation reads
    up to 3.9 points low: 21.7% against 25.6%. So the board is safe today because two errors
    cancel. A measured pair lifts the floor, and then the low reading shows. Found on 2026-12-21,
    in one set of runs against the event simulation. Not reproduced. Open.

63. A cycle's latency has no fixed point — §4. Take a sync back edge that more than 1% of the
    requests take, with no timeout. Each round adds one lap, so the solve runs 64 rounds, reports
    `unfinished`, and shows one lap unrolled, 135 ms. The true p99 is about two laps, because the
    count of laps is geometric. Sized on 2026-12-21, with a probe by hand. Open.

64. A hot partition can share its machine with another partition — §1.2. With fewer replicas than
    shards and a skewed key, the hot partition shares a machine, and `toCapacity` (`node.ts`)
    gives it a whole machine. Found on 2026-12-21 by reading the code, and not measured. Open.

65. On an overloaded tree with retries, the storm solve stops at about half the rate that the
    system holds — §4. Take the 13-node retried bench tree at 4 times its traffic. Each solve ends
    `oscillating` at 64 rounds, from a calm start and from a storm. The first node serves
    11,390.8 rps from the calm start and 5,575.2 rps from the storm. The event simulation holds
    one state, with a stall of 2 s or with no stall. In 5 seeds that node answers 11,779 rps where
    its calls run in parallel, and 7,609 rps where they run one after the other. So the storm
    figure is 52.7% or 26.7% low. At 8 and 16 times the traffic the solve gives the same rates.
    The headroom panel reads the storm solve, so it can show a worse state than the system holds.
    The direction is safe. Found on 2026-12-21, against the event simulation. Open.

66. At the edge, the board shows a retry storm where a simulation does not always fail — §4. A small
    server runs at 95%, and its queue empties in about the time of the timeout of the call into it.
    The board shows "Retry storm", and 100% of the requests fail. The solver calls 234 designs a
    retry storm. In 20 of them, a second event simulation, which is not in the repository, showed
    less than 1% failed requests and no storm that lasts. That simulation is written separately from
    the one of §9, with its own code, and it can make a surge in the traffic. The item, found on
    2026-12-26, is open, and its direction is safe.

---

## 9. What the event simulation measures

The event simulation is a simulation with a clock, in `tests/event-simulation/`. It runs small
designs, and the solver solves the same designs. The table in §9.2 gives the error of the board
against the event simulation, at the entry of each design. The event simulation is a test
instrument, and it never answers for the solver (ADR-010). `docs/evidence/scope-model-trust.md`
has the measurements behind the rows. The event simulation is also a model, so §9.4 and §9.5 give the
three checks of the event simulation itself.

### 9.1 How the event simulation models a service

- A service has parallel servers for its own work, and a thread pool for the requests that it
  holds. The number of servers gives the rate that the registry states.
- A request takes a thread, waits for a server, does its own work and frees the server. Then it
  makes its calls, and then it frees the thread.
- A service time is log-normal through the p50 and the p99 that the solver resolves. The event
  simulation takes its capacity figures from `resolveCapacity`, so the two answers start from the
  same inputs.
- Requests arrive as a Poisson process, from clients that do not wait for an answer.
- A service with a rate limit has a token bucket in front of it. The bucket fills at the rate and
  holds one second of it. A request that finds no token fails at once, with no service.

The event simulation has five assumptions:

1. A target continues the work that a caller abandoned.
2. A retry starts with no delay, because the model has no backoff (§7).
3. A queue serves in the order of arrival.
4. A fleet is one pooled queue. The board reads N independent queues (§2.2), which overstate
   congestion. `narrow-pool-fleet` measures that difference. Other rows run a fleet too, as
   `stall`, `held-slots`, `held-threads` and `pool-on-a-full-store-10` to `-12`. What this assumption
   moves in those rows is not measured. The pooled
   queue has `queueCapacity` places for each replica, as the board has.
5. A service has no shed threshold. It serves up to its full rate, and it refuses a request only
   when its thread pool and its queue are full. The board refuses above `shedAbove` (§2.4). So
   above its rate, the board answers up to 10% less than the event simulation. `over-rate` shows
   4%, and the `shared-store` rows at the rate of their store show 9% to 10%.

   It also moves the switch of a caller's pool. Past its rate, a store of the board admits less,
   so the hold of a caller is short. The pool then passes the store one replica early (§8 item
   40). That error is in the unsafe direction for latency: at the switch, the p99 is 28% to 66%
   low.

`scope-model-trust.md` names the first three. Phase 57.5 found the fourth, when it gave each row
of §7 a status. Phase 56 found the fifth.

The event simulation counts an answer or a failure in the measured time when it happens there, and
not by the arrival of its request. A count by arrival omits each request that is still in a
service when the run ends, and those are answers. In `held-slots` they are 6% of the answers.

The event simulation does not test bursts of arrivals or consumers of a queue. It tests clients
that wait for an answer on demand, and not in the error table (§9.6). `docs/evidence/testbeds/bursty-arrivals.mjs` measures bursts for one node
(§2.1). The designs of T4 to T6 load each target to a third of its rate or less. So those rows
measure how the model composes calls, and not congestion.

### 9.2 The error table

Each figure is the board less the event simulation, at the entry. A positive figure means that the
board gives more than the event simulation. A `shared-store` design has two entries, `a` and `b`,
and a row for each.

- **Answered** is the rate of answered requests, as a difference in percent.
- **Errors** is the share of failed requests, as a difference in percentage points. On a small
  rate, a small change in the count gives a large difference in percent.
- **p50** and **p99** are the latency at the entry, as a difference in percent.
- A dash means that the event simulation measured nothing to compare with. In `stall`, the event
  simulation answers no request after the stall.

A design with a call that a share of the requests makes has two rows. One writes the call as
a fan-out below 1, and one writes it as a share (T1).

| Design                         | What it checks                                                             | Answered | Errors |   p50 |   p99 |
| ------------------------------ | -------------------------------------------------------------------------- | -------: | -----: | ----: | ----: |
| `control-1500`                 | One App Server at 50% of its rate: the congestion formula (§2.3)           |       0% |  −0.01 |    0% |   −1% |
| `control-2400`                 | The same, at 80%                                                           |       0% |  −0.01 |    0% |   +1% |
| `control-2700`                 | The same, at 90%                                                           |       0% |  −0.01 |    0% |   +7% |
| `chain`                        | A chain of three: the board adds the quantiles (T6)                        |      +1% |  −0.01 |  −10% |  +51% |
| `chain-correlated`             | The same, when a slow request is slow at each service                      |       0% |  +0.01 |   −2% |   +7% |
| `timeout-chain`                | The same, with a timeout of 70 ms and no retry                             |      −2% |  +2.06 |   −9% |  +39% |
| `parallel-3`                   | Three calls in parallel                                                    |      +1% |  +0.02 |  −12% |  +22% |
| `sequence-3`                   | Three calls in sequence (T5)                                               |       0% |   0.00 |  −48% |  −13% |
| `parallel-x10`                 | A fan-out of 10, in parallel                                               |       0% |  −0.01 |   −5% |  +27% |
| `sequence-x10`                 | A fan-out of 10, in sequence (T5)                                          |       0% |  −0.06 |  −74% |  −51% |
| `rare-call, as a fan-out`      | 1 request in 10 calls a slow service, written as a fan-out of 0.1 (T1, T4) |       0% |  +0.01 | +301% |  +83% |
| `rare-call, as a share`        | The same, written as a share of 0.1                                        |       0% |  +0.01 |   −8% |  +83% |
| `rare-call-dead, as a fan-out` | The same, and the target fails each call (T1)                              |    −100% | +89.99 | +333% | +265% |
| `rare-call-dead, as a share`   | The same, written as a share                                               |       0% |  +0.03 |    0% | +265% |
| `cache`                        | A cache that answers 85% in front of a store (T4)                          |       0% |  +0.01 |   −9% |  +64% |
| `held-slots`                   | A full thread pool (T9, A3 of the product audit)                           |       0% |  +0.15 |    0% |   +1% |
| `held-slots-parallel`          | The same, with three calls in parallel                                     |     +26% |  −4.77 |  −21% |  −17% |
| `back-pressure`                | A caller in front of a store at 120% of the rate of the store              |      −9% |  +7.63 |   −2% |   +8% |
| `pool-on-a-full-store-10`      | 10 App Servers in front of a store at 175% of its rate (§8 item 40)        |      −9% |  +5.21 |   −1% |   +1% |
| `pool-on-a-full-store-11`      | The same with 11: the board passes the store one replica early             |      −9% |  +5.33 |  −31% |  −28% |
| `pool-on-a-full-store-12`      | The same with 12: the board frees the pool one replica early               |      −9% |  +5.23 |  −74% |  −66% |
| `rate-limit`                   | A caller of a service with a limit of 100/s, at 123% of it (§1.8)          |       0% |  +0.13 |   −7% |  +30% |
| `rate-limit-retried`           | The same, and the caller tries each call twice (§8 item 26)                |       0% |  +0.06 |  +15% |  +54% |
| `over-rate`                    | One App Server at 120% of its rate: its queue and its thread pool fill     |      −4% |  +3.52 |   −1% |   −1% |
| `narrow-pool`                  | 4 servers and 4 threads, at 75% of the rate (item 24 of §8)                |      −1% |   0.00 |  +11% |  +10% |
| `narrow-pool-12`               | The same with 12 threads, at 90%                                           |      −1% |   0.00 |  +27% |  −11% |
| `narrow-pool-fleet`            | `narrow-pool` with 4 replicas: one queue for the fleet (§9.4)              |       0% |   0.00 |  +45% |  +49% |
| `short-queue`                  | 4 servers, 8 threads and no queue, at 90% (item 25 of §8)                  |      −3% |  +2.36 |   −4% |  +14% |
| `short-queue-over`             | A caller of 4 servers, 36 threads and no queue, at 150% of their rate      |       0% |  +0.02 |   +3% |   +5% |
| `held-threads`                 | 4 servers and 10 threads, then a call of 52 ms, at 80% (item 24 of §8)     |       0% |   0.00 |  +56% |  +53% |
| `held-threads-over`            | The same, at 90%: the threads are too few                                  |      −2% |  +1.93 |   +4% |   +1% |
| `pool-wait`                    | 15 threads and more servers, at 90% of the threads (item 28 of §8)         |       0% |  +0.01 |    0% |  +17% |
| `one-server`                   | 1 server and 128 threads, at 75% of the rate: the spread of §2.1           |       0% |   0.00 |  +55% |   −1% |
| `stall`                        | A stall of 2 s, with 3 attempts and no retry budget (T7)                   |        — | −99.95 |     — |     — |
| `stall-with-budget`            | The same, with a retry budget of 0.1                                       |       0% |  −0.02 |   −8% |  +29% |
| `shared-store-wide, a`         | Two callers share one store at its rate. `a` has 512 threads and `b` 128   |     −10% |  +9.90 |   −2% |   +3% |
| `shared-store-wide, b`         | The same, at `b`                                                           |     −10% |  +6.57 |    0% |   −8% |
| `shared-store-narrow, a`       | The same, with 32 threads at `a`                                           |      −9% |  +7.04 |   −1% |   −1% |
| `shared-store-narrow, b`       | The same, at `b`                                                           |     −10% |  +9.90 |   −9% |  +41% |
| `shared-store-even, a`         | The same, with 128 threads at each                                         |     −10% |  +7.69 |    0% |   −1% |
| `shared-store-even, b`         | The same, at `b`                                                           |     −10% |  +9.90 |   −4% |  +14% |
| `shared-store-saturated, a`    | Both callers offer 3,000 rps, and both thread pools stay full              |     −10% |  +3.44 |    0% |   +3% |
| `shared-store-saturated, b`    | The same, at `b`                                                           |     −10% |  +3.44 |    0% |   +3% |
| `shared-store-quiet, a`        | Both callers below the rate of the store                                   |       0% |  −0.01 |   −8% |  +32% |
| `shared-store-quiet, b`        | The same, at `b`                                                           |       0% |  +0.01 |   −8% |  +32% |
| `shared-store-unequal, a`      | Both callers offer 2,000 rps. `a` has 2,048 threads and `b` 512 (item 26)  |     −10% |  +5.35 |    0% |   +4% |
| `shared-store-unequal, b`      | The same, at `b`                                                           |     −10% |  +5.30 |    0% |   +4% |

The largest error is `stall`, which is T7. The board answers from the calm start, and the event
simulation stays in the storm after its stall. The row does not change. The recovery figure of §4
reports the storm instead, which closed item 18 of §8.

The thread pool ceiling of Phase 56 repaired three rows. `held-slots` was T9, which is A3 of the
product audit. The board answered 313% more than the event simulation there, and it now answers
the same rate. In `back-pressure` and `over-rate`, the p50 and the p99 are now near those of the
event simulation. The difference in the answered rate and in the errors of those two rows is the
shed threshold of assumption 5, and it stays.

`held-slots-parallel` is `held-slots` with three calls in parallel. It shows the error that the
ceiling keeps, which is item 20 of §8. The board reads the wait on parallel calls as the wait on
the slowest call (§3.4). A caller in the event simulation waits for the longest of the three
calls. That wait is longer when the three calls have the same service time. The hold time of the
board is then too short, and its ceiling is 26% too high.

The row is the largest size of that error, because the work of each call in the event simulation
is independent. When a slow request is slow at each service, the error is 0%. At a correlation of
0.5 it is 18%.

The error also increases with each level of parallel calls. On a tree where each service calls
three services, the ceiling of the root is 19% too high with 40 services. With 121 services it is
45% too high, and with 364 services 68%. With one call for each service, it is 4% too low with
5 services. The p99 of a chain errs more than in `chain` too: with five services it is 73% high,
and with six 81% high. `docs/evidence/testbeds/concurrency-ceiling/parallel-wait.ts` prints these
figures: `pool 0 0.5 1` for the correlations, and `tree "3 4"` for 121 services.

Six rows show items 24, 25 and 28 of §8, which the second pass of Phase 56 repaired on
2026-12-09. The service in each has few servers or few threads. The board reads its pool as a
closed network (§1.7), and a shallow buffer as an M/M/c/K queue (§2.1).

- In `narrow-pool` the board refuses nothing, as the event simulation does, and its p50 of 39 ms
  is 11% high. Before the repair the board refused 4.6%, and its p50 was more than 5 seconds.
- In `held-threads` the board refuses nothing too. Its p50 is 194 ms and its p99 872 ms, where
  the event simulation gives 125 ms and 569 ms. Item 35 of §8 has the cause.
- In `narrow-pool-12` the board refuses nothing, and its p50 of 76 ms is 27% above that of the
  event simulation. It refused 1.3% until the board counted its servers from the mean (§1.1).
- In `held-threads-over` the threads are too few for the load. The event simulation refuses 5.0%,
  and the board refuses 6.9%. Before the repair the board refused 15.6%.
- In `short-queue` the board refuses 2.36 points more than the event simulation. Before the
  repair the board refused nothing.
- In `pool-wait` the p50 agrees, where it was 25% low. The p99 is 17% high, which is item 35 of
  §8.

Each of the six runs for 900 s. Near the rate, the p99 of a run of 120 s changes by 20% from seed
to seed. `thread-sweep.ts` and `held-threads.ts` in `docs/evidence/testbeds/concurrency-ceiling/`
print the mean of five seeds for each design.

`narrow-pool-fleet` is `narrow-pool` with 4 replicas, and neither side refuses. The board reads 4
queues, and the event simulation shares one queue between the replicas (§9.4). So the p50 of the
board is 45% high and its p99 49% high, where those of `narrow-pool` are 11% and 10% high. The
design runs for 900 s.

`one-server` has 1 server and 128 threads, at 75% of its rate. The board gives a p50 of 103 ms
where the event simulation gives 67 ms, and the p99 agrees. For a figure that is not measured,
the board takes the spread of an exponential service time (§2.1). The service time of the design
has less spread. The design runs for 8 hours, because the p99 of one server changes by 18% from
seed to seed in a run of 1 hour.

`short-queue-over` puts a caller in front of a store with 4 servers, 36 threads and no queue. At
150% of its rate, the store refuses a third of the calls, and the caller has threads to spare.
The board agrees with the event simulation there. The design runs for 900 s too, and
`short-queue-store.ts` in the same folder prints it at six levels.

The `shared-store` rows check the shared wait of Phase 56. Two callers with thread pools call one
store, and the store has one queue. So a call from each caller waits the same time there. The
board finds that wait, and each caller serves its threads over its own hold and the wait.

- Where the store is at its rate, the board answers 10% less than the event simulation, with up to
  10 points more errors. That is the shed threshold of assumption 5. The board refuses above 90%
  of the rate of the store, and the event simulation refuses nothing.
- The rate that the board serves at each caller, before the store refuses, is 0.07% below the
  exact answer in §9.4. That is the margin that a ceiling keeps below a step.
- The p50 of each caller is within 4% of the event simulation, except for `b` in
  `shared-store-narrow`, at −9%, and for the two rows of `shared-store-quiet`, at −8%. The
  board adds the wait, which is a mean, to both quantiles of a caller that it does not
  hold back. The wait in the event simulation has a spread.
- The p99 of `shared-store-quiet` is 32% high because the board adds the quantiles of a chain
  (T6), as `chain` shows. That also adds to the p99 of `b` in `narrow` and in `even`.
- `shared-store-unequal` was the case of item 26 of §8. The store refuses half of the calls, and a
  refused call returns at once. Since the repair the pool of `b` is not full. Each caller answers
  10% less than the event simulation, and that 10% is the shed threshold. The p50 and the p99 of
  each caller are within 5%. Before the repair `b` answered 21% less, and its p50 was two times
  that of the event simulation.

The seed is 20261206, `EVENT_SIMULATION_SEED` in `tests/event-simulation/simulate.ts`. The
tolerance is 4 points for the answered rate, 0.5 for the errors, 2 for the p50 and 5 for the p99.
Each tolerance is the largest spread of that figure over five seeds, plus half a step of the
rounding in the table.

### 9.3 How a row changes

The tests in `tests/event-simulation/` read this table, and run each design at the seed above. A
solver change that moves a figure by more than its tolerance makes them fail. The row then changes
in the same commit, with the sign-off of the product owner in the header of
`tests/simulation/solver-parity.test.ts`. The control rows must also stay inside the error that §2.3 states.

`pnpm exec tsx docs/evidence/testbeds/model-trust/event-simulation.ts` prints the detail behind
each row: the rate that each service gets, and the timeline of a stall.

### 9.4 How the event simulation is checked

The rows of §9.2 compare two models. Where both make the same assumption, an agreement between
them says nothing about a real system. So two checks test the event simulation against something
that is not a model of its own, and §9.5 gives a third.

**The operational laws.** Each run checks its own counts before it answers. Each request that
arrives gets one result, or it is still open when the run ends. No more requests are open than
the service holds. And Little's law joins the population of each service to the latencies that
the run records (Denning and Buzen, 1978).

These laws hold for each run of any system, so a break is a defect in how the event simulation
counts. `checkOperationalLaws` in `tests/event-simulation/simulate.ts` does the check. A latency
that is 0.01 ms short on each request makes it fail.

**An exact answer.** `tests/event-simulation/product-form.test.ts` compares the event simulation
with the exact rate of two full thread pools that share one store. Each full pool is a fixed
population of requests. With exponential service times and one queue in order of arrival at each
station, this network has a product form (Baskett, Chandy, Muntz and Palacios, 1975). So the rate
of each caller is an exact sum over the states of the network.
`tests/event-simulation/product-form.ts` does the sum.

| Threads at `a` and `b` |        Exact rate | Event simulation, five seeds | Board, served | Board, answered |
| ---------------------- | ----------------: | ---------------------------: | ------------: | --------------: |
| 128 and 128            |         1,030 rps |                        ±0.2% |        −0.07% |            −10% |
| 32 and 128             | 412 and 1,648 rps |                        ±0.2% |        −0.07% |            −10% |
| 512 and 128            | 1,648 and 412 rps |                        ±0.2% |        −0.07% |            −10% |

The event simulation agrees with the exact rate within 0.2% in each case. With log-normal service
times it agrees within 0.3%, so the shape of the service time does not move these rates.

The board serves 0.07% below the exact rate in each case, which is the margin that a ceiling
keeps below a step. At 512 and 128 threads the shared wait is 285 ms against a limit of 299 ms
for the full queue of the store. The limit is its drain time and its pool wait. The
answered rate is 10% low in all three cases, which is assumption 5.

### 9.5 The congestion formula against exact M/M/c

One node with exponential service, a mean of 10 ms and no thread pool has an exact answer: M/M/c.
`docs/evidence/testbeds/erlang-c/against-the-event-simulation.ts` compares three figures with it.

- **The event simulation**, against M/M/c at its own mean and count of servers. It draws
  exponential times with the mean of the log-normal through the stated pair, 9.66 ms here.
- **The board**, as it ships. It counts its servers at the mean service time (§1.1), as the
  event simulation does.
- **The formula of §2.1 at the true count of servers.**

Each figure is the error against the exact quantile, in percent.

| Servers | Load | Event simulation p50 |    p99 | Board p50 |    p99 | Formula p50 |    p99 |
| ------: | ---: | -------------------: | -----: | --------: | -----: | ----------: | -----: |
|       1 |  0.5 |                +0.6% | +12.3% |     +0.0% |  +0.0% |       +0.0% |  +0.0% |
|       1 |  0.7 |                +2.2% |  +1.8% |     +0.0% |  +0.0% |       +0.0% |  +0.0% |
|       1 |  0.8 |               -11.7% | -17.3% |     +0.0% |  +0.0% |       +0.0% |  +0.0% |
|       1 |  0.9 |                -4.8% | -17.6% |     +0.0% |  +0.0% |       +0.0% |  +0.0% |
|       4 |  0.5 |                -2.8% |  -0.6% |     -3.8% |  +5.1% |       -3.8% |  +5.1% |
|       4 |  0.7 |                -0.9% |  +0.1% |     -8.5% | +13.8% |       -8.5% | +13.8% |
|       4 |  0.8 |                +3.0% |  -1.2% |    -10.1% | +16.6% |      -10.1% | +16.6% |
|       4 |  0.9 |               +10.8% |  -2.4% |     -8.7% | +12.1% |       -8.7% | +12.1% |
|      16 |  0.5 |                +0.6% |  +0.5% |     -0.0% |  +0.1% |       -0.1% |  +0.1% |
|      16 |  0.7 |                +0.5% |  -0.1% |     -1.3% |  +2.4% |       -1.8% |  +2.0% |
|      16 |  0.8 |                +2.2% |  +2.1% |     -4.4% |  +7.6% |       -5.3% |  +6.5% |
|      16 |  0.9 |                +2.0% |  -4.3% |     -9.9% | +22.5% |      -11.9% | +19.7% |
|      64 |  0.5 |                -0.4% |  +0.1% |     +0.0% |  +0.0% |       -0.0% |  +0.0% |
|      64 |  0.7 |                +0.2% |  -0.1% |     -0.0% |  +0.0% |       -0.0% |  +0.0% |
|      64 |  0.8 |                +0.0% |  -0.3% |     -0.2% |  +0.4% |       -0.2% |  +0.3% |
|      64 |  0.9 |                +0.2% |  +0.2% |     -2.6% |  +3.9% |       -2.9% |  +3.6% |

**The event simulation agrees with M/M/c.** From 4 servers, its error is within 5%, except for
one p50 of 11%. A node with one server has a rate of 100 rps, so a run of 100 s holds few independent
samples. Over five seeds, the error at one server changes sign, and the p99 moves by up to 30%.
Over eight runs of 1,000 s at 16 servers and ρ = 0.9, the mean error of the p99 is −0.9%.
`tests/event-simulation/erlang-c.test.ts` holds the rows at 16 and 64 servers and ρ = 0.9. Its
tolerance is 6% on the p50 and 8% on the p99.

**The formula is exact at one server, and errs as §2.3 says at more.** At 16 servers and
ρ = 0.9, the p50 is 12% low and the p99 20% high.

**The board errs as the formula does.** Its figures are those of the formula at 4 servers, and
within 3 points of them at 16 and 64 servers. Until 2026-12-08 the board counted its
servers at the median service time, so a node stated at 4 servers had 3 on the board. At 4 servers
and ρ = 0.8, its p99 was then 39% high, where the formula is 17% high. For a log-normal service
with the spread of the App Server, the median is 15% below the mean. For exponential service it is
31% below.

### 9.6 Clients that wait for an answer

The board and the error table offer each node its load whatever happens to the requests. That is
an open stream of arrivals, from clients that do not wait for an answer. A real client often
waits: it sends a request, waits for the answer or the failure, and then sends the next one.

`simulate` takes such clients on demand, as a closed loop of N clients. Each client thinks for an
exponential time with a mean of Z. The loop then offers N / (Z + R) requests a second. R is the
time to an answer or a failure. R0 is the median time to an answer at a twentieth of the rate,
and N is rps × (Z + R0) / 1000. So a calm loop offers the rate of the row. A think time of 1 s
is people, and 100 ms is a busy caller. `docs/evidence/testbeds/waiting-clients/against-open-arrivals.ts`
runs the rows that are in overload, at the seed of the error table. Each figure is of the entry.
`tests/event-simulation/waiting-clients.test.ts` holds three of its results.

| Design              | Clients               | Offered | Answered | Errors |    p50 |
| ------------------- | --------------------- | ------: | -------: | -----: | -----: |
| held-slots          | the board             |     500 |      121 |  75.9% |        |
|                     | open arrivals         |     498 |      121 |  75.7% |  5.2 s |
|                     | 1,002 clients, Z 1 s  |     362 |      122 |  66.3% |  5.2 s |
|                     | 552 clients, Z 100 ms |     121 |      121 |   0.2% |  4.4 s |
| held-slots-parallel | the board             |     500 |      121 |  75.9% |        |
|                     | open arrivals         |     497 |       96 |  80.7% |  6.6 s |
|                     | 1,141 clients, Z 1 s  |     502 |       96 |  80.9% |  6.6 s |
|                     | 691 clients, Z 100 ms |     514 |       96 |  81.3% |  6.6 s |
| back-pressure       | the board             |   2,400 |    1,799 |  25.1% |        |
|                     | open arrivals         |   2,399 |    1,981 |  17.4% | 317 ms |
|                     | 2,471 clients, Z 1 s  |   1,993 |    1,991 |   0.1% | 237 ms |
|                     | 311 clients, Z 100 ms |   1,988 |    1,986 |   0.1% |  53 ms |
| over-rate           | the board             |   3,600 |    2,849 |  20.9% |        |
|                     | open arrivals         |   3,599 |    2,975 |  17.3% | 212 ms |
|                     | 3,643 clients, Z 1 s  |   3,032 |    2,982 |   1.7% | 204 ms |
|                     | 403 clients, Z 100 ms |   2,977 |    2,976 |   0.1% |  34 ms |
| stall               | the board             |   2,000 |    1,999 |   0.1% |        |
|                     | open arrivals         |   1,992 |        0 | 100.0% |        |
|                     | 2,039 clients, Z 1 s  |   1,853 |        0 | 100.0% |        |
|                     | 239 clients, Z 100 ms |   1,965 |    1,963 |   0.1% |  20 ms |

**Clients that wait get the answered rate of open arrivals, within 1%.** The entry serves what its
capacity lets it serve, whatever kind of client sends the work. In `stall` this is not so: the
smaller population there recovers. The board itself errs on these rows as §9.2 says: the same rate
on `held-slots`, 26% high on `held-slots-parallel`, 9% low on `back-pressure` and 4% low on
`over-rate`. On `stall` it answers each request, and open arrivals get no answer.

**The error share depends on what the entry holds.** Each entry here holds 640 requests: 128 slots
and a queue of 512. The clients that are not thinking are N − X·Z, where X is the answered rate.
When they fit in the entry, the overload is a wait and not an error. On `held-slots` at 100 ms,
540 clients are in the entry and 0.2% fail. At 1 s, 880 are in the entry, and 66% fail. On
`over-rate` at 1 s, 661 are in the entry, and 1.7% fail. So the error share of the board is a
figure for open arrivals, and for a population that is more than the entry holds. It has the error
of §9.2 there. Below that, the same overload shows as a wait of up to 4.4 s at the median, and the
error share is near zero.

**A closed loop limits a storm.** Its clients cannot offer more than N / Z, whatever the retries do.
On `stall`, 239 clients at 100 ms recover from the stall on five seeds of five. 600 clients at
250 ms and 2,039 at 1 s do not recover on any of the five, and nor do open arrivals.

**So the error share and the recovery figure of the board are on the safe side for clients that
wait, but not on `held-slots-parallel`.** There the board reads 75.9% of errors, and each kind of
client gets about 81%. They are not figures for such clients. A design that serves waiting clients
reads a high error share as a long wait, until its clients are more than it holds.

## 10. How each figure is checked

No real system is available to check the model against. So each figure rests on the strongest
check that needs no real system. Phase 56.5 wrote this section, and each step of that phase adds
to it (`docs/roadmaps/56.5-checks-that-need-no-real-system.md`).

### 10.1 Four kinds of check

The kinds are in order, the strongest first. Each claims a different level of agreement. The
levels come from the docking of two models (Axtell, Axelrod, Epstein and Cohen, 1996).

| Kind                   | What agrees                                                                   | Level of agreement                                  | What it cannot show                                                                  |
| ---------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Exact                  | The figure and a closed form, or a law that holds for each run of any system  | The same number, within a stated margin             | A case that the closed form does not describe                                        |
| The event simulation   | The figure and a second model with a clock (§9)                               | The same distribution, within the tolerance of §9.2 | An assumption that the two models share (§9.4), or a design that is not in the table |
| A metamorphic relation | The change in a figure and a known direction, for a known change to the input | The same order, and no size                         | Whether the size is correct                                                          |
| Production data        | An input, or a figure in the healthy regime, and the Alibaba traces           | The same shape, for a fleet far from saturation     | A figure in overload (`scope-alibaba-traces.md` §5)                                  |

An agreement at one level is not evidence at a higher level. A figure that the event simulation
checks is not exact. A relation that holds says nothing about the size of the figure.

### 10.2 The strongest check of each figure

| Figure                                              | Strongest check today                                                                                                                                | Known error                                                                                                                                                                                                                                                   | Where                  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| The served rate at a full thread pool               | Exact, for two full pools that share one store                                                                                                       | −0.07% there. With parallel calls it is too high: +26% with three calls, and +68% on a tree of 364 services (§8 item 20). Two callers of one full pool do not get an even share (§8 item 43). For a retried call into a full pool, see §8 items 21, 26 and 33 | §9.4, §9.2             |
| The answered rate, elsewhere                        | The event simulation                                                                                                                                 | −10% at a node at its rate: the shed threshold (§9.1). −100% for a rare call that fails, as a fan-out (T1). In `stall` it answers all, and the simulation 0                                                                                                   | §9.2                   |
| The error share                                     | The event simulation                                                                                                                                 | 10 points high at a node at its rate. 5 points low at a full pool with parallel calls. 100 points low in `stall`, and 90 high for a rare call that fails (T1)                                                                                                 | §9.2                   |
| The congestion of one node                          | Exact, for exponential service: M/M/c                                                                                                                | With the true count of servers: p99 up to 26% high, p50 up to 14% low, at ρ ≥ 0.9. The board's figures are within 3 points of the formula's at 16 and 64 servers (§9.5)                                                                                       | §2.3, §9.5             |
| The congestion of one node, with log-normal service | The event simulation                                                                                                                                 | p99 7% high at ρ = 0.9 with many servers. With few servers or few threads: p50 up to 56% high, p99 from 11% low to 53% high                                                                                                                                   | §9.2, the control rows |
| The p50 and the p99 of a path                       | The event simulation                                                                                                                                 | p99 from −66% (a pool one replica early) to +265% (a rare call that fails). p50 from −74% (ten calls in sequence) to +333% (that rare call, as a fan-out)                                                                                                     | §9.2                   |
| The break point of the headroom panel               | None of its own. It reads the status of each node (§5), so it has the error of each figure that sets a status. A node that only fails is not a break | —                                                                                                                                                                                                                                                             | §4                     |
| The recovery figure                                 | The event simulation, on one design                                                                                                                  | It assumes clients that do not wait for an answer. A small population of clients that wait recovers where it says "does not" (§9.6). On an overloaded tree with retries, and at the edge of a storm, see §8 items 65 and 66                                   | §4, §9.2 `stall`       |
| Utilisation and status                              | Arithmetic on the stated rate. Its error is the error of that rate                                                                                   | —                                                                                                                                                                                                                                                             | §1.4, §1.5             |
| `costUnits`                                         | Arithmetic. Three weights are a published price, and nothing compares a figure with a bill                                                           | —                                                                                                                                                                                                                                                             | §5.1                   |

The product form of §9.4 assumes exponential service and one queue in order of arrival at each
station. The event simulation agrees with it within 0.2%, and within 0.3% for log-normal service.

### 10.3 The metamorphic relations

`tests/simulation/solver-relations.test.ts` solves the trees of `tests/bench/designs.ts`, with 13 and 40
nodes, and checks two kinds of relation on each.

- **A change that names nothing new changes no figure.** There are six such changes: new ids,
  another order of nodes and edges, a layout, and a node that nothing calls. Also a request class split
  into two equal halves, and a request class with no traffic. Each holds within a relative error of
  10⁻⁹.
- **More traffic never lowers the error share, the p50 or the p99, on a fleet of fixed size.**
  Each holds from 0.5× to 16×. A fleet with an autoscaler is outside these relations, as the next
  paragraphs say.

Three relations are not in the file, because a real system breaks them too:

- More replicas in the middle of a synchronous tree can raise the error share. A served call holds
  the thread of its caller longer than a refusal does.
- More replicas upstream can raise the p99, because more load reaches the nodes below.
- More traffic can lower the answered rate, through work that a later refusal wastes, and through
  retries.

**On the starters and the complex fixtures, the file checks one relation from 0.5× to 16×, in
steps of 0.05×.** A node that reads `queueing` with a backlog serves less than it is offered. A
backlog is work that the node cannot hold, so the node cannot serve all of its load. Two defects
broke this relation, and a grid of whole factors missed both. Each held for less than 0.1% of the
traffic:

- A caller tests its ceiling with a trial at a rate `STEP_MARGIN` above the rate that it asks.
  Where the scaler of a callee adds a replica in that margin, the trial gave the callee threads
  that it did not have. Then the search of the callee did not run. From 3.847× to 3.850×,
  `ingest` in `ingest.write-path` served 23,100 rps, and its threads let through 19,576 rps.
  Repaired on 2026-12-14.
- A node that sheds at its capacity served the lower of two rates, and the two were compared by
  their totals. The totals were the same, so a rounding bit chose the mix of request classes. In
  `feed.design.yaml` at 15.7× and 15.85×, the mix sent less traffic to Posts, and Publish API lost
  its ceiling. The p50 fell by 11%. Repaired on 2026-12-14.

**An autoscaler's replica step lowers the latency, and this is correct.** The step adds a replica
(§1.2, §4). The utilisation of the node falls, and its queueing wait falls with it (§2). The p50
and the p99 fall by that wait and by no more.

Example: the App Server fleet of `tests/simulation/solver-relations.test.ts` gets 2,000 rps. It goes from 2
to 3 replicas from 2.10× to 2.15×. Its queueing wait in the p99 falls from 0.0675 ms to 0. The
p50 of the design falls by 0.018 ms, from 12.018 ms to 12.000 ms. The fall is small, because a
wide fleet waits little until its utilisation is high. The tolerance of the relations is 10⁻⁶
relative, so the fall is above it.

Behind a thread pool the fall is larger. Just above 3.85×, `ingest` in `ingest.write-path` goes from
11 to 12 replicas, and its pool wait goes. The p50 falls from 411.32 ms to 126.65 ms.

The file checks that an autoscaled fleet lowers the p50 only at a replica step, and by no more
than the queueing wait that the step removes. It also checks that the p50 of `ingest.write-path`
does not fall in the last 0.2% of the traffic below each step of its scaler.

**On a fixed fleet, more traffic can lower the p50 by less than 10⁻⁴ relative.** The bench trees
show no fall. The starters and the complex fixtures show two small falls, and no relation of the
file covers them:

- Item 19 of §8. Where the solve needs one round more, the stop rule ends a slow loop at another
  point. `checkout.fan-out` falls by up to 4.9×10⁻⁵ at five steps of 0.05× from 5.8× to 10.85×.
- Item 39 of §8, a pool at a fixed rate. In `feed.design.yaml` from 15.65×, the node `edge` serves 59,940 rps
  under a ceiling that does not move. Its pool wait is what is left of threads ÷ rate after its
  own work and the mean wait of its calls. The mean wait of its calls increases with the traffic,
  so its pool wait decreases by the same time. The p50 adds the pool wait in full and the wait of
  the calls at its median. So the p50 falls by 6.7×10⁻⁵ at each step of 0.05×.

Item 24 of §8 broke both relations of traffic until `41a9fc58` repaired it on 2026-12-09. One
App Server with 4 threads refused 24.7% of its requests at 0.9 of its rate, and 5.1% at its rate.
The two tests of item 24 were expected failures until the repair. They pass now.

### 10.4 What the claim of a single-digit error rests on

`CLAUDE.md` says that with measured figures the error is a single-digit percent for some figures,
and much larger for others. The table above shows where the single digit holds today, and where it
does not.

- **It holds** for the served rate of two full thread pools that share one store (§9.4). Each call
  there has one attempt, and no call is parallel. It also holds for the congestion of one node with
  64 servers, up to ρ = 0.9.
- **It does not hold** for five kinds of figure:
  - the served rate at a full thread pool that two callers share, or that a retried call reaches
    (§8 items 21, 26, 33 and 43)
  - the served rate at a full thread pool with parallel calls. With three calls it is 26% high
  - the p99 of a node with few servers. With 16 servers it is 7.6% high at ρ = 0.8, and 22.5%
    high at ρ = 0.9 (§9.5)
  - the quantiles of a path
  - the answered rate and the error share of a node at its rate.

Each of these errors has an item in §8 or a row in §7. Phase 68, the number pass, repairs some
of them. When a repair lands, the row above changes in the same commit.

### 10.5 The patterns of real systems

A pattern is a behaviour that real systems show, from a source that is independent of the model.
A pattern checks the behaviour of the model, and not the size of a figure. Phase 56.5 collected 34
patterns from the Alibaba traces, the Meta paper of ATC '23, and incident reports.
`docs/evidence/scope-patterns.md` has each pattern, its source and its evidence.

| Kind                      | Patterns | The model shows it | Partly |  No |
| ------------------------- | -------: | -----------------: | -----: | --: |
| The shape of a call graph |        9 |                  3 |      4 |   2 |
| The behaviour under load  |       24 |                  8 |     12 |   4 |

One pattern of the shape, that fleets run far from their rate, is an input and gets no verdict.

- **The model shows the storm that outlives its trigger, with the figures of the source.** Bronson
  and others (HotOS 2021) give a store of 300 rps and one retry after 1 s, and a system that
  recovers only below 150 rps. The recovery figure gives the same boundary: the storm start
  recovers at 145 rps, and not at 150. The calm state collapses at 272 rps and not at 300, because
  the store sheds from 90% of its rate (§10.2). A retry budget of 0.1 removes the stuck state.
- **Each "partly" is a pattern that turns on time.** The model gives the state after the event,
  and not its course. That is the cost of a model with no clock (§7).
- **Two patterns of the shape are wrong in direction, and both are known.** Calls in sequence are
  read as parallel (item 17 of §8), and own time does not grow with the count of calls (§7).
- **The model states a design by averages.** Real graphs vary from one request to the next. One
  service at Alibaba takes a median of 24 shapes, and the most common holds 44% of its traces. A
  mean carries the load and not the tail.
