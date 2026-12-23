# The simulator audited, module by module — 2026-09-01

The queueing model stopped assuming one server in `ab132ce`, the largest move the solver has
taken. Before building on it, every load-bearing module of the simulation was read against its
own reasoning: is each choice stated, is the stated reason sound, is each limitation on the
record, and does the code do what its comment says. `docs/reference/MODEL.md` is the durable result — the
choices, their reasons, and their limits in one place. This file is the evidence: what was
measured, what was found, and the decisions that are now waiting.

**Method.** Four passes in parallel over four slices — the queueing closed form and its
composition with the drain plateau; the node model (capacity, sharding, write cost, autoscale,
status, occupancy); the edge model (reach, failure, timeouts, retries, the wait); and
propagation (served fraction, the fixed point, the headline, the workload, the cache). Every
flaw below was reproduced in a scratch test against the real solver and the numbers are the
observed ones; concerns that could not be reproduced are marked suspected. Two testbeds that
already existed were reused (`testbeds/`), and one new measurement was taken with the same
virtual-clock rig (§1).

**What is landed in the same commit as this file:** documentation only. The stale mechanism in
`walk.ts`, the stale `writeCostMultiplier` docstring, the "one non-monotonicity" claim in two
places, the `queueDepth` citation note's 0.7–0.85 figure, the `skewPenalty` promise, the
hardcoded `2.326`, and `CLAUDE.md`'s third number. **No solver number moved.** §5 lists what
would, with a recommendation each, for sign-off.

---

## 1. One factor on two quantiles — measured, and the explanation was backwards

`walk.ts` applied the mean-derived congestion factor to both the p50 and the p99 and explained
the p99 overstatement as "real queueing widens a distribution as it fills — the p99 grows faster
than the p50 — and scaling both by one number holds the shape fixed". Simulated M/G/c on the
virtual clock, inflation over the unloaded quantile, 400k arrivals a run:

| c   | service        |    ρ | sim p50 | sim mean | sim p99 | model (mean) | additive p50 | additive p99 |
| --- | -------------- | ---: | ------: | -------: | ------: | -----------: | -----------: | -----------: |
| 1   | lognormal 3.75 |  0.7 |    2.22 |     2.57 |    3.35 |         2.61 |         2.89 |         1.50 |
| 1   | lognormal 3.75 |  0.9 |    5.89 |     7.01 |    9.27 |         7.22 |         8.30 |         2.94 |
| 1   | exponential    |  0.9 |    9.67 |    10.31 |   10.67 |        10.00 |        13.77 |         2.85 |
| 36  | lognormal 3.75 |  0.9 |    1.10 |     1.08 |    1.03 |         1.08 |         1.10 |         1.03 |
| 36  | lognormal 3.75 | 0.95 |    1.29 |     1.25 |    1.14 |         1.26 |         1.31 |         1.08 |
| 36  | exponential    |  0.9 |    1.18 |     1.12 |    1.04 |         1.12 |         1.17 |         1.02 |
| 36  | exponential    | 0.95 |    1.50 |     1.36 |    1.11 |         1.38 |         1.53 |         1.08 |

**The widening is real at one server and reversed at thirty-six.** At c = 1 the sojourn
distribution does widen — p99 inflates more than the mean — so the multiplicative form is exact
for exponential service and **understates** the p99 of a tighter service (9.27 against 7.22,
−22%). At c = 36 the queue wait is a near-constant additive shift, the distribution narrows
relatively, and the p99 inflates **less** than the mean while the p50 inflates **more**: the
multiplicative form overstates the p99 (1.38 against 1.11, +24%) and **understates the p50**
(1.38 against 1.50, −8%).

So the comment paired the right conclusion with the mechanism from the other regime. Three
things follow and are now in `docs/reference/MODEL.md` §2.3: the `Cs²` floor is what keeps the corpus safe
at c = 1; the p50 is understated by 2–8% at ρ ≥ 0.9 on wide components, the first number in the
model known to err in the unsafe direction; and the additive column is why the obvious fix is
not one — at one server it understates the p99 by 3.5×. The right form is the quantile of a sum,
§5 item 10.

_Corrected on 2026-12-07: the simulated M/M/c figures above were up to 7% from the exact values.
At c = 36 and ρ = 0.95, the exact p50 is 1.581 and the exact p99 is 1.132. So the p50 is 13% low
there, and the p99 is 22% high. At ρ ≥ 0.9 and 15 to 200 servers, the p50 is up to 14% low.
`docs/reference/MODEL.md` §2.3 has the exact values._

## 2. The drain branch fires at the shed threshold, and every scenario steps there

`ab132ce` replaced `min(service × congestion, service + drain)` with an explicit full-queue
branch, because under a 36-server congestion of 1.12 the `min` reported a node at 323% offered
as 20ms. The branch reads `served < offered`. Every shipped component declares `shedAbove` in
[0.9, 0.99], so that condition is true from the first refused request, and the schema defines
`shedAbove` as the utilisation at which a component "begins shedding **rather than** queueing"
— the admitted traffic sees the queue held at the threshold, which is what `servedFraction`'s
own comment says and what `walk.ts` quotes two paragraphs above the branch that contradicts it.

Per component, in isolation, at one replica:

| component            |   c | shed | congestion(shed) | p99 just below | just above |   step |
| -------------------- | --: | ---: | ---------------: | -------------: | ---------: | -----: |
| `net.api_gateway`    |  90 | 0.97 |             1.26 |         25.1ms |     54.1ms |   2.2× |
| `compute.app_server` |  36 | 0.95 |             1.38 |         62.0ms |    215.7ms |   3.5× |
| `cache.redis`        |   1 | 0.95 |             1.38 |          5.5ms |     14.2ms |   2.6× |
| `cache.cdn`          | 200 | 0.98 |             1.17 |          7.0ms |     47.0ms |   6.7× |
| `stream.log`         | 160 | 0.99 |             1.33 |         23.9ms |   25,018ms | 1,047× |
| `net.load_balancer`  | 100 | 0.98 |             1.39 |         11.1ms |     18.2ms |   1.6× |
| `storage.nosql`      |  36 | 0.90 |             1.12 |         20.2ms |    103.3ms |   5.1× |
| `queue.broker`       |  90 | 0.99 |             1.62 |         24.3ms |    3,348ms |   138× |
| `storage.search`     |  30 | 0.90 |             1.16 |        104.1ms |    602.0ms |   5.8× |
| `storage.sql`        |  24 | 0.90 |             1.21 |         38.9ms |    160.0ms |   4.1× |
| `storage.vector`     |  15 | 0.90 |             1.40 |         84.1ms |    401.3ms |   4.8× |
| `compute.worker`     |  25 | 0.95 |             1.58 |        348.2ms |    732.0ms |   2.1× |

And on the shipped scenarios, `p99 / errorRate`, three readings of the branch:

**A — current: full when `served < offered`.**

| scenario |     2× |   2.2× |       2.25× |     2.5× |          6× |       6.05× |     7× |        7.1× |      8× |
| -------- | -----: | -----: | ----------: | -------: | ----------: | ----------: | -----: | ----------: | ------: |
| ingest   | 83/0.1 | 85/0.1 | **168/1.1** | 168/10.7 |      168/61 |      168/61 | 168/66 |      168/67 |  168/70 |
| feed     | 91/0.0 | 91/0.0 |      91/0.0 |   91/0.0 |      92/0.0 |      92/0.0 | 96/0.0 | **228/0.2** | 228/8.8 |
| checkout | 89/0.1 | 89/0.1 |      89/0.1 |   89/0.1 | **160/0.1** | **340/2.5** | 350/37 |      350/40 |  351/58 |

**B — never full: the old `min` form, congestion held at `shedAbove`.** The schema's literal
reading. Latency never cliffs; the drain plateau is dead for every shipped component.

| scenario |     2× |  2.25× |    2.5× |     4× |     6× |  6.05× |     7× |   7.1× |     8× |
| -------- | -----: | -----: | ------: | -----: | -----: | -----: | -----: | -----: | -----: |
| ingest   | 83/0.1 | 85/1.1 | 85/10.7 |  85/43 |  85/61 |  85/61 |  85/66 |  85/67 |  85/70 |
| feed     | 91/0.0 | 91/0.0 |  91/0.0 | 91/0.0 | 92/0.0 | 92/0.0 | 96/0.0 | 98/0.2 | 98/8.8 |
| checkout | 89/0.1 | 89/0.1 |  89/0.1 | 89/0.1 | 89/0.1 | 89/2.5 |  97/37 |  98/40 | 100/58 |

**C — full when `offered ≥ effectiveRps`: capacity gone, not merely a threshold crossed.**

| scenario |     2× |  2.25× |         2.5× |     4× |     6× |       6.05× |     7× |   7.1× |          8× |
| -------- | -----: | -----: | -----------: | -----: | -----: | ----------: | -----: | -----: | ----------: |
| ingest   | 83/0.1 | 85/1.1 | **168/10.7** | 168/43 | 168/61 |      168/61 | 168/66 | 168/67 |      168/70 |
| feed     | 91/0.0 | 91/0.0 |       91/0.0 | 91/0.0 | 92/0.0 |      92/0.0 | 96/0.0 | 98/0.2 | **228/8.8** |
| checkout | 89/0.1 | 89/0.1 |       89/0.1 | 89/0.1 | 89/0.1 | **340/2.5** | 350/37 | 350/40 |      351/58 |

**Recommendation: C.** It is the M/M/c/K answer — below capacity the bounded queue almost
never fills and Erlang-C is the wait; at capacity it fills and every admitted request waits the
whole of it — and it is the one reading consistent with both the `shedAbove` docstring and the
drain's own rationale ("past full, latency saturates and loss grows"). It keeps the plateau alive
as the saturation number where B kills it, and it moves the step to where the queue is actually
full where A puts it at a one-percent refusal. What it costs is honesty about `shedAbove`: the
registry gives Postgres and nginx a proactive shedder they do not have, and between the threshold
and capacity C models that shedder as holding the queue. That is the schema's claim, and it
should be stated on the field rather than left implicit.

What A got accidentally right is worth naming so it is not re-derived as an argument for A:
`ingest.write-path` at 2.25× doubles its p99 at a 1% error rate, which reads as the "latency goes
before errors" lesson the re-authoring was meant to restore. It teaches that a 36-way store at
91% offered has its queue full, which is false under every model here.

## 3. Findings by module

Ranked by severity. Each was reproduced; the numbers are observed.

### 3.1 The node

**N1 — Write cost reaches status only (high; FIXED, see §4).** `storage.sql` × 4 unsharded, 12,000 writes/s:
utilisation 3.0, `saturated`, served 12,000 of 12,000, `errorRate` 0.0001, p99 32.7ms with
0.68ms of queueing (the walk's ρ is 0.75). At 3,800 writes/s it reads `shedding` while serving
everything. `chargedForUtilisation` is applied in `solve.ts` alone; `servedFraction` and the
walk divide uncharged rates. Every rule keyed on `status: saturated` (`retry-storm`,
`sync-no-timeout-into-saturated`, `queue-consumer-cannot-keep-up`) fires on a node whose
behaviour is unchanged. The parity header's "moved nothing in the corpus" was true because the
corpus has no case. Seen independently in the scenario sweep: `checkout`'s `ledger` at 8×
reports ρ 1.62 and sheds nothing.

**N9 — A node reads `shedding` while serving every request (medium; FIXED, see §4).** Found by
opening the board rather than by a test, which is the Phase 40 lesson arriving on schedule. An
imported design showed `inventory-db` at `Shedding 95%` with `Shed 0.0%` on the next line, and a
tail of 62.0ms against a declared 45.0ms with `Queued 0` beside it. `toStatus` read the threshold
inclusively and `servedFraction` caps served at `effectiveRps × shedAbove`, so a node exactly ON
its threshold served everything and was called a shedder.

**Not a boundary crossing — a pin.** Reproduced with two app servers of the same size in a chain:
once the first saturates it is capped at 95% of a capacity the second also has, so the second
lands on `0.9500000000` and sheds `0.0000000000%`, unchanged at 3×, 4×, 8× and 16×. Any pair
where the upstream's shed cap equals the downstream's capacity times its own threshold does this,
permanently. The reproduction is now `tests/simulation/solve.test.ts`, "does not call a node shedding while
it serves every request", and reverting the fix fails it.

**N2 — `skewPenalty` breaks its promise under writes (medium; FIXED with N1, see §4).** `storage.nosql` × 8, keySkew
0.5, writes only: `utilisation / evenlyDistributedUtilisation` is 5.0 and `skewPenalty` reads
2.5, because the counterfactual uses uncharged offered load. `datastore.hot-partition`'s "the
gap IS the skew penalty" holds on reads only. Follows from N1.

**N3 — `writeCostMultiplier`'s docstring contradicted its code (doc, fixed here).** It said
"UNSHARDED datastores only … returns 1 for every sharded store"; the code charges
`copiesPerShard` and measures 1.5 at six replicas over four shards and 2 at eight, with the
solved utilisation 0.208 against an uncharged 0.104. Commit `94a830e` changed `toCapacity` and
its docstring and left this one.

**N4 — The card's queue is not the queue the latency carries (medium).** App server × 1 at ρ
0.95: `queueDepth: 0`, `queueingMs: 17.0`, M/M/c L_q ≈ 15 requests, in-flight 55 of 128. The
card shows overflow beyond the thread pool; the latency shows the M/M/c queue; one number,
labelled as if it were the other.

**N5 — The skewed drain is fleet-sized (low, safe).** `feed.read-path`'s `posts` (2 replicas, 4
shards, keySkew 0.85): drain 151.5ms against the per-replica `queueDepth / rpsPerReplica` of
85.3ms, ratio 1.775 = `shardCount × hottestShardShare`. At 8× it reports 169.5ms where the
per-replica reading is 103ms. The walk's own comment — "twice the machines is twice the queue
and the same drain time" — is the cancellation the skew term breaks. _Both halves landed
2026-09-03 — §5 items 7 and 19; the second as the write's duration, not the copies._

**N6 — `QUEUEING_UTILISATION = 0.7` rationale stale (low numerically; FIXED, see §4).** Inflation at 0.7 is
≤ 1.003 on nine components, 1.047 on Redis, 1.031 on the vector store. The legend says
"Waiting". No shipped rule moves: `service.blocked-not-busy` needs `utilisation < 0.5`,
`fanout.into-loaded-dependency` uses 0.8 and cites 0.7 as "where queueing starts".

**N7 — `c` on the median.** Little's Law wants the mean, 14–35% above the median across the
corpus. Congestion at ρ 0.9, median → mean: app server 1.120 → 1.096, nosql 1.120 → 1.078,
search 1.157 → 1.103, sql 1.215 → 1.150, vector 1.402 → 1.275, worker 1.203 → 1.150. Safe
direction; self-consistent with both schema checks.

**N8 — `compute.realtime` costs a 50,000-step recursion per congestion call.** Twenty solves of
a two-node design: 105ms with a realtime node, 1ms with an app server;
`parallelQueueingFactor(50000, …)` is 1.6ms a call and returns 1.000 at every ρ. A traffic
sweep is nine solves and the walk calls it twice per node per segment per round.

### 3.2 The edge

**E1 — Breaker, `shed` fallback and budget scale a quantile by a population fraction (high,
unsafe).** `edgeWaitMs` returns `attemptedWait × madeFraction × (1 − openFraction)`, a mean
correction on a quantile — the error `retry-wait.ts` was written to remove, one line after it.
Simulated mixtures against the code, pair p50 10 / p99 40:

| case                       | sim p99 | code p99 |      | sim p50 | code p50 |
| -------------------------- | ------: | -------: | ---: | ------: | -------: |
| breaker `openFraction` 0.2 |    38.0 |     32.0 | −16% |         |          |
| breaker `openFraction` 0.5 |    33.9 |     20.0 | −41% |       0 |      5.0 |
| `shed`, N = 1, p = 0.5     |    34.0 |     20.0 | −41% |       0 |      5.0 |
| budget 0.5, N = 3, p = 0.5 |    62.0 |     56.3 |  −9% |    13.9 |     15.0 |

The p99 of a population half of which waits nothing is the 98th percentile of the other half,
not half its 99th. Understated on every design that sets one of the three.

**E2 — `exceedance` reads a zero-width pair as an exponential with a median 6.6× too low
(medium, unsafe below T = p99).** `exceedance(10, 10, T)`: T = 8 → 2.5%, T = 10 → 1%, T = 12 →
0.4%, T = 1.5 → 50%. A service that always takes 10ms times out at 100% below 10 and 0% above.
`toMean`, `maxOfN`, `interpolateP95` and `serviceTimeVariability` all read the same pair as a
point mass. Reached by `compute.realtime` (p50 = p99 = 900,000) and by any target the full-queue
branch collapses to `(p50 + drain, p99 + drain)`.

**E3 — Fan-out retried as a batch in the wait, per call in load and failure (medium; FIXED, see §4).** Load
and residual model each of the N calls retried independently at the per-call rate; the wait
models one attempt as a max of N, retried at that rate. Fanout 3, attempts 3, no timeout, per-
call model against the code: p = 0.1 p50 18.4 / 17.4, p99 57.9 / 61.8; p = 0.3 p50 24.2 / 20.8
(−14%), p99 70.1 / 78.7 (+12%). `checkout.fan-out`'s `orders → records` is the shipped case.

**E4 — The reach gate is a step of stated shape and unstated size (low, visible).** client → api
→ {fast, slow(`share`)}: `share` 0.49 → 0.51 moves the headline p50 15ms → 27ms and the p95
71 → 84; the p99 is unchanged because its gate is 0.01. `share` is a field the widened starters
now use.

**E5 — suspected.** `EdgeState.timeoutRate` publishes the rate conditional on the target
having served the call; the panel reads as unconditional. Off by `(1 − f)`, visible only on a
target that both fails and is slow.

Verified sound, for the record: `maxOfN` is exact against a simulation of the max of N
log-normal draws (N = 3 p50 16.28 / 16.29, p99 50.40 / 50.33; N = 10 p50 24.40 / 24.43, p99
62.88 / 63.01); the attempt-count mixture, `attemptMultiplier` and `residualFailure` share one
geometric law (unbudgeted); truncating a max of N at T equals truncating each call, so fan-out
and timeout compose; `f + (1 − f) t` is the disjoint-outcomes model, not merely independence.

### 3.3 Propagation and the headline

**P1 — A workload source outside the design dilutes availability (medium).** Two 50% segments,
one sourced at a node that does not exist: `totalRps` 8,000, the client's error rate 10%,
`system.availability` 0.95. `entryRates` injects it, `advanceRound` drops it, `systemMetrics`
counts it in both denominators. Reachable: removing a node repoints no workload, and
`assertDesignIntegrity` never sees the workload (invariant 4).

**P2 — The cap misreports a deep acyclic design (low).** A 70-node chain: `growing`, 64
iterations, "nothing in this loop has a capacity ceiling — the worst is at 0.2× its own
capacity", `Divergence.kind: "over-capacity"` naming a node at ρ 0.17, because `highestScoring`
accepts any positive score. No loop, every node has a ceiling.

**P3 — "The one non-monotonicity" is stale (doc, fixed here).** Autoscaling makes
`effectiveRps` a `ceil` step in offered load. Two adversarial shapes swept 0.5×–16× in 0.02
steps, 1,550 solves, all settled within 11 iterations — suspected, not reproduced.

**P4 — The headline `p95` is fitted across segments (low).** p50 20 from one segment, p99 36
from another, p95 30.3 describing neither.

**P5 — The cache key holds language-layer fields (low).** Renaming a segment or changing its
colour is a miss; `solveKey` stringifies the workload raw.

**P6 — Every edge off a cache carries misses only (design; the phantom port note is FIXED, see §4).** An async `cache →
stream.log` edge gets 300 rps of 2,000. There is no port on `Edge.from`; `cdn.yaml` describes
one.

**P7 — Unawaited async loss is invisible above the node (design; ADDRESSED by a rule, see §4).** Broker shedding
50.5%, api at 0.05%, headline 0.05%.

**P8 — `payloadBytes` is declared, formatted, and read by nothing (RESOLVED as language-layer, see §4)** — the `RetryPolicy.budget`
shape again.

Verified sound: the convergence crossover arithmetic (1e-4 × 5,000 = 0.5); the damping
eigenvalue argument; `queueDepth` absent from loss (M/M/1/K); the headline maxima as recorded
decisions; entry-weighted error rate; `trafficFactor` on shares only.

## 4. What has landed

**`db61c55` — documentation only, no number moved.** The stale mechanism in `walk.ts` (§1); the
`writeCostMultiplier` docstring, which said sharded stores return 1 while the code charges
`copiesPerShard` (N3); "the one non-monotonicity" in `graph.ts` and `solve.ts`, which autoscaling
had made a second one (P3); the `queueDepth` citation note, which dated the plateau's takeover to
the old factor (§2); `skewPenalty`'s promise in `output.ts` (N2); `CLAUDE.md`'s third number,
which said the M/M/1 factor had not moved. The hardcoded `2.326` in `serviceTimeVariability` was
going to become `lognormal.ts`'s own `toSigma`, which that file argues for; it moves a fat-tail
fixture by 0.006% and so waits in §5 with the rest, with a comment saying why it stays.

**Fan-out retried per call (E3).** `edgeWaitMs` takes the fan-out now instead of a pre-widened
pair, and folds it into one quantile level: the track, less the breaker's rejected share, then
rooted at `1/N` because `P(max ≤ t) = P(single ≤ t)^N`. The retried mixture is inverted at that
level, so each of the N calls is retried on its own and the caller waits for the slowest — which is
what load and failure had always modelled.

Measured against a simulation of the per-call process, 400,000 draws on a 10/40 pair: every case
within 1.2% at both tracks, fan-out 8 included, where the audit measured the batch reading at p50
−14% and p99 +12%.

**Nothing in the corpus moved, and that is the interesting part.** The two forms agree wherever
retries do not actually happen, and `checkout.fan-out`'s `orders → records` — the only edge that
both fans out and retries — runs at a base error rate of 0.01% at every rung the ladder reaches
where its target is not already on the drain plateau. Directly compared on a realistic pair the
forms differ by 11.3% at a 30% failure rate and by 0.0% at 0.01%. So the guard reconstructs the old
form and asserts the gap, rather than pinning a number that would pass under either.

**One thing was tried and reverted on the way, worth recording.** `maxOfN` looked subsumed by
`quantileAt` at a rooted level, and deleting it meant giving `quantileAt` the exponential fallback
that `lognormal.ts` states at the top of the module. That broke a parity fixture, and correctly: a
walked pair of `(0, X)` is a REAL zero — the median request is a cache hit on a component with no
service time — not a missing p50 to be read as an exponential. `maxOfN` owns what a degenerate pair
means and stayed.

**Async loss reaches a surface, as a rule and not an engine change (P7).** A broker shedding half
its publishes left the headline at the base error rate, because the headline is what callers
experienced and a fire-and-forget caller experienced success. That reading is right; what was
missing was anywhere else to say it. `async.silent-loss` says it, and it needed no code:
`EdgePredicate` already carries `onCallerBudget` and a full `NodePredicate` on `to`, so "an edge
nobody waits on, into something turning work away" was expressible and no rule had ever matched
`mode: async`.

Two decisions inside it. It fires on `shedding` as well as `saturated`, where
`queue.consumer-cannot-keep-up` takes saturation alone and argues that shedding is graceful — true
from the consumer's side, where the broker refusing is the broker protecting itself, and false from
the producer's, where a refused publish is a message that no longer exists. And `onCallerBudget:
false` is the whole rule: an `async` edge the caller awaits propagates the failure like a `sync`
one, so the loss is already on the board. Invisibility is the finding, not the loss.

Two neighbours were corrected in the same pass. `cdn.yaml` described a `misses` port that
`Edge.from` does not have (P6) — the port is what a SECOND edge off a cache would need, and nothing
has needed one, so the note now says what is true. And `payloadBytes` is documented as the language
layer's rather than carried as an unread field (P8): it is not the shape `RetryPolicy.budget` had,
because there is nothing for it to drive without a bandwidth capacity nobody has proposed, and
`solveKey` already strips it beside `label` and `color`.

**The two queues, named apart (N4).** The inspector gained an `in queue` row —
`latencyBreakdownMs.queueingMs`, the node's own wait, computed on every solve and drawn on no
surface at all. The face's `waiting` row is the DOWNSTREAM half of the same split, so the one part
of a node's latency that is the node's own fault was the invisible one. A time rather than a count,
because that is the unit the model carries.

The existing count is `backlog` now rather than `queued`, and that rename is what makes the pair
legible: it is in-flight work past `concurrency`, the buffer `DeclaredCapacity` calls the queue in
FRONT of the component, which is a different queue from the one a request waits in once admitted.
Two adjacent rows both saying `queue` would have made things worse. `NodePanel`'s `BothQueues`
story asserts both labels and the absence of the old one.

**The `queueing` word, and the rule it had been silencing (N6).** `toStatus` fired the status on
`utilisation >= 0.7 OR inFlightRatio >= 1`. The first half is gone, so the word means one thing:
this node holds more work than its concurrency allows, which is what the badge copy has said since
it was written — "throughput still has room", the opposite of what the other branch fired on.

Two arguments already in the codebase decided it rather than a preference. `colours.ts` states
that a status colour anywhere means something is wrong; a node at 77% with nothing shed, no queue
and a tail four tenths of a millisecond above its declared one is not wrong.
`renderUtilisationBar` states that length is how full and the icon is how bad, and it already ticks
each component's own `shedAbove` on the track — so throughput headroom is drawn positionally, per
component, against the threshold that means something, where 0.7 was one global number describing
no component and calibrated to a congestion of 3.3× that the model no longer produces.

A new tone was considered and is not available: the ramp is tuned to a 124–191 luma band for
deuteranopia, which puts any colour between healthy and queueing at a yellow-green indistinguishable
from green at that lightness.

Measured across the ladder before it went:

- **Four node-rungs change**, all `queueing` to `healthy`: `checkout`'s ledger at 4×, `feed`'s posts
  and authors at 6×, `ingest`'s events at 2×. Every one between 76% and 81%, nothing shed, no
  queue, latency within 5% of unloaded.
- **No rule finding moves.**
- **Two breaking points disappear** — `checkout`'s mailer and `ingest`'s firehose — naming nodes
  that never shed or saturate at any rung on the ladder.

**And it turns on a rule that had never fired.** `service.blocked-not-busy` carried
`utilisation < 0.5` as a margin below the 0.7 ambiguity line, and every genuinely blocked node in
the corpus sits between 57% and 67% — inside the margin. The guard written to disambiguate the word
was the only thing stopping the rule from ever explaining it.

**The guard was re-anchored rather than removed, and the corpus caught the difference.** Dropping it
outright made the rule fire on a node blocked AND at 89% of its own ceiling, where "not busy" is a
lie; `tests/simulation/rule-corpus.test.ts` had that case pinned. It is `utilisation < 0.7` now, which is a
claim about throughput headroom rather than a margin below a threshold that no longer exists. The
rule fires on `checkout`'s orders, `feed`'s feed and `ingest`'s ingest, blocked with a third of
their throughput unused and saying nothing until now.

`QUEUEING_UTILISATION` had two jobs and now has one, so it is `DEFAULT_AUTOSCALE_TARGET`. Same
value, and it was never really about queueing: 70% is where a scaler is conventionally held.

**What it costs, recorded rather than buried.** Between 70% and its own shed threshold a node reads
`healthy` while its tail runs up to about 1.4× its declared one — 5% at the worst point the shipped
corpus reaches. A threshold on congestion rather than on utilisation would say that properly, and is
the follow-up; a per-component utilisation is not, since it lands near 90% on wide components and
50% on Redis.

**The four that needed no sign-off, because none of them moves a number on valid input (P1, P2,
P5).** A workload segment whose `source` names no node is dropped by `entryRates` rather than
injected and then silently discarded downstream — it was inflating `totalRps` and diluting
availability to 0.95 on a design where every real request succeeded, and it is reachable by
ordinary use since removing a node repoints no workload. It now raises
`solve.segment-source-missing` as well, because traffic a reader declared and the board never
showed is the failure the scenario suite was written against.

`divergenceAt`'s over-capacity arm requires a utilisation of at least 1 — `highestScoring` accepts
any positive score, so a 70-node acyclic chain named its first node as over-capacity at 17%. And
the `did-not-converge` message says "loop" only when `cycleNodeIds` is non-empty; a chain longer
than the 64-pass budget runs out of passes rather than feeding back, which the explain text now
teaches. `solveKey` stops holding `label`, `color` and `payloadBytes`, so renaming a segment is a
cache hit rather than a miss for an identical answer.

**The fifth was measured and dropped.** Short-circuiting Erlang-B for `compute.realtime`'s 50,000
servers has no exact form: the recursion underflows to zero at ρ ≤ 0.5, where it could break early,
and never underflows at ρ = 0.9, where the answer still rounds to exactly 1. So the cheap early
exit buys nothing at the load that matters, and a threshold on `c(1 − ρ)` would need a bound on
Erlang-C that nobody here has derived. It stays a cost — 105ms for twenty solves against 1ms —
recorded rather than half-fixed.

**The wait's three populations, into the mixture (E1).** A breaker's `openFraction`, a retry
`budget` and a `fallback: "shed"` each scaled the quantile by a ratio of expected attempts — the
mean-times-quantile error `retry-wait.ts` was written to remove, one line after it. Two are
populations now: `retriedFraction` splits the attempt-count law into the requests a budget lets
retry and the ones it does not, and `shed` moves the doomed final attempt down a slot, which at one
attempt lands on zero attempts and is a call that failed fast. The breaker stays in `edgeWaitMs`
because it is exact and needs no fit — a rejected call costs nothing, so the answer is the attempted
distribution read at `(q − f)/(1 − f)`, and at or below `f` it is the point mass itself.

Measured against a mixture of 400,000 draws on a 10/40 pair, p50 and p99:

| case                            | old error | new error |
| ------------------------------- | --------: | --------: |
| breaker `openFraction` 0.2      |      −16% |     +0.3% |
| breaker `openFraction` 0.5      |      −41% |     +0.1% |
| breaker `openFraction` 0.8      |         — |     +0.1% |
| `shed`, 1 attempt, p = 0.5      |      −41% |     −0.7% |
| `shed`, 3 attempts, p = 0.5     |         — |     −0.2% |
| budget 0.5, 3 attempts, p = 0.5 |       −9% |     +0.2% |
| breaker 0.3 with 3 attempts     |         — |     −0.5% |
| plain retry, unchanged          |     −0.6% |     −0.6% |

`quantileAt` in `lognormal.ts` is what the breaker needed: any level of the fitted pair, returning
the two STATED levels as stated rather than recovering them through a log and an exp, which came
back three ulps out and would have moved every design that has no breaker at all. `interpolateP95`
is now one line of it, since both were spelling "read the fitted pair at a level".

**Nothing shipped moves**: no scenario declares a breaker, a budget or a `shed` fallback, so the
whole corpus is identical. Three tests were added and each of the three populations mutated back to
its scalar separately; each fails exactly one test.

**One reading looks like an error and is not.** At a quantile exactly equal to the rejected share
the model returns zero and the simulation a hair above. The quantile function of a mixture with an
atom is a step there, and `inf{x : F(x) ≥ q}` is the convention: half the callers waited nothing,
so the median did.

**The coupled pair — the write charge and the drain branch (N1, N2, §2), signed off with the
crossings measured first.** One `chargedLoad` in `design-index.ts` is now the only conversion from a
rate map to the read-equivalents capacity is measured in, and `servedFraction`, the walk and the fix
resolver all read it. `walkNode` fills its queue at capacity rather than at the shed threshold
(option C above). `design/fix.ts` replays both, so the fix button proves a number the board agrees
with.

What moved, measured across the full ladder on all four scenarios:

- **The drain branch alone moves exactly one number in the corpus.** `checkout.fan-out` at 6×, p99
  159.6 → 89.1 and p50 107.4 → 20.3, errors unchanged. `records` sits at 90.2% shedding 48 requests
  of 21,648, and was being charged a full queue for it.
- **The write charge moves `checkout.fan-out` and nothing else.** Its `ledger` is an unsharded
  relational store on two replicas: at 6× it went from 122% utilisation serving every request to
  241% serving 3,671 of 9,827. The offered load nearly doubles because shedding causes failures
  which cause retries, which is the storm the scenario is named for.
- **One SLO crossing moves in the whole corpus**: checkout fails p99 and error rate at 6× rather
  than 8×, so its cliff sits between 4× and 6×. Feed, collab and ingest are identical at every rung.
- **`ingest.write-path` does not move**, which is worth knowing given its name: its store is sharded
  four ways at one replica, so one copy holds each partition and a write lands once. This does NOT
  resolve its pending re-authoring.

**Nothing in the suite caught any of it.** All 1,927 tests passed through both changes before the
guards were written, so three tests were added and each mutation run separately: the drain branch
(`tests/simulation/solve.test.ts`, the shedding-versus-capacity pair), the write charge on throughput (the same
store serving 7,200 as reads and 3,600 as writes), and the write charge on **congestion**, which
survived the first two mutations and needed a fixture below the shed threshold where a write can
only cost queueing. `tests/scenario/scenario-solve.test.ts` pins the 6× rung.

**The shedding threshold, strict (N9).** `toStatus` now reads `utilisation > shedAbove` where it
read `>=`, so it agrees with `servedFraction` about a node sitting on its threshold. One
character. It is a coherence fix rather than a model change — the two halves of one threshold
disagreed, and the served side is the one that matches what the schema says the field means — but
it does change a `status`, so it is recorded here rather than folded into the documentation
commit. **Blast radius is zero: all 1,926 tests passed before the guard was added.** The node in
the reproduction now reads `queueing` at 95%, which is earned — thirty-six servers at that load
inflate the tail to 62ms against a declared 45ms.

It leaves one contradiction on that same card, and this is the cleanest example of it: `Queued 0`
beside seventeen milliseconds of queue in the latency (N4).

## 4b. Asked and declined — the congestion threshold

Removing the `queueing` status's throughput branch (N6) left an obvious follow-up: replace the
global 0.7 with a threshold on CONGESTION, which is per component and derived rather than global
and arbitrary. It was asked and declined the same day, on a measurement.

Where congestion crosses 1.10, against each component's own shed threshold:

| component            | crosses 1.10 at | sheds at |     band |
| -------------------- | --------------: | -------: | -------: |
| `cache.cdn`          |           0.971 |     0.98 |  0.9 pts |
| `storage.nosql`      |           0.890 |     0.90 |  1.0 pts |
| `net.api_gateway`    |           0.945 |     0.97 |  2.5 pts |
| `stream.log`         |           0.965 |     0.99 |  2.5 pts |
| `storage.search`     |           0.875 |     0.90 |  2.5 pts |
| `net.load_balancer`  |           0.950 |     0.98 |  3.0 pts |
| `queue.broker`       |           0.945 |     0.99 |  4.5 pts |
| `storage.sql`        |           0.853 |     0.90 |  4.7 pts |
| `compute.app_server` |           0.890 |     0.95 |  6.0 pts |
| `compute.worker`     |           0.857 |     0.95 |  9.3 pts |
| `storage.vector`     |           0.795 |     0.90 | 10.5 pts |
| `cache.redis`        |           0.833 |     0.95 | 11.7 pts |

**The band is the parallelism, inverted**, and that reframes the original defect. The problem with
0.7 was not that the number sat in the wrong place; it is that for nine of thirteen components
there is no gradual-degradation regime to name. A wide queue is flat and then it cliffs — that is
the physics the whole arc established, and the status ramp was asking for a step the model does not
produce. A one-point band also almost never contains a rung of the traffic ladder.

**Declined**, with the terms to re-ask on written down: it should be a **rule** rather than a status
if it is ever built, since a rule may fire only where a ramp exists without reading as uneven,
carries an explain, and spends no colour in a band where nothing is refused; and §4's `in queue` row
already states the same fact as a number, per node, with no threshold at all. **Re-ask when a
component with genuinely low parallelism enters the registry.**

## 4c. Measured and not landed — the quantile of the sum

§1's correction left an obvious repair: stop multiplying both quantiles by a MEAN factor and read
each off the sum of the wait and the service. The wait's distribution is known — zero with
probability `1 − C`, an exponential otherwise — the service is already fitted, and means and
variances add, so a moment-matched log-normal reads either quantile in closed form with no
iteration. `testbeds/quantile-of-sum.mjs` builds both forms and checks them against the same
virtual-clock M/G/c, 160 readings over four service shapes, five parallelisms and four loads.

**It is a clear win exactly where the model is told the truth about variability, and no help
where it is not.** Mean and worst absolute error, both tracks:

| service p99/p50 |               `Cs²` |              today |   quantile of the sum |
| --------------- | ------------------: | -----------------: | --------------------: |
| 6.93            |                1.00 |   6.6% · worst 32% |  **3.3% · worst 19%** |
| 20              |                4.25 | 22.6% · worst 100% | **13.5% · worst 76%** |
| 3.75            | 0.38 (floored to 1) |  12.4% · worst 72% |     11.7% · worst 72% |
| 1.5             | 0.03 (floored to 1) | 26.7% · worst 158% |    30.5% · worst 158% |

The top two rows are where `serviceTimeVariability` passes the declared shape through. The bottom
two are where it floors `Cs²` at 1 — which every shipped component hits, since the widest ratio in
the registry is 6.0.

**The two are entangled, and that is the finding.** Run the same grid with the floor OFF and the
current form understates a tight service's p99 by 48% to 67% at `p99/p50 = 1.5`, where the sum form
holds between −14% and +13%. Put the floor back and the current form's error drops to 27% mean —
because forcing `Cs² = 1` on a service whose real value is 0.03 OVERSTATES congestion by about as
much as the multiplicative form understates the tail. **Two wrongs partially cancelling**, which is
why replacing one of them alone makes the tight-service case slightly worse rather than better.

**Not landed.** On the registry as it ships the change buys nothing: every component is in the
floored regime, where the two forms are within a percentage point of each other. Where it buys a
lot is a design built from a trace import — measured pairs earn the variability term, which is
CLAUDE.md's sizing claim as arithmetic — and there it roughly halves the error on both tracks.

**The terms to re-ask on.** Taking it means taking the floor with it, and the floor is a
deliberate, recent decision (§13): a guessed tail must not buy the model headroom, and it is what
keeps the corpus honest about numbers nobody measured. Re-ask when a component ships
`benchmarked`, or when enough designs arrive from traces that the measured path is the common one
rather than the exception. The price is unchanged from §5: every loaded latency in the corpus
moves, and the crossings re-derive.

## 5. Waiting for sign-off — each moves a solver number

Ranked by severity × confidence. "Moves" is the blast radius on the shipped corpus.

| #      | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Size | Moves                                                                                                                                                             | Recommendation                                                                                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ~~1~~  | ~~Charge writes in `servedFraction` and the walk's ρ~~ — **LANDED**, see §4 (N1, N2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | S    | every unsharded datastore with a write segment at replicas > 1: `checkout`'s `ledger`, `ingest`'s `events`; nothing in the parity corpus                          | **Do it.** The status already claims it; behaviour should follow the number the face shows.                                                                                  |
| ~~2~~  | ~~Full-queue branch at `offered ≥ effectiveRps`~~ — **LANDED**, see §4 (§2, option C)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | S    | every scenario's step moves from the shed threshold to capacity (tables in §2); `ingest` 2.25× → 2.5×, `feed` 7.1× → 8×, `checkout` 6× → 6.05×                    | **C.** B kills the plateau; A contradicts the field it fires on.                                                                                                             |
| ~~3~~  | ~~Breaker, `shed` and budget into the wait **mixture**~~ — **LANDED**, see §4: a point mass at `networkMs` with the rejected population's weight, and a permitted/refused split of the attempt law (E1)                                                                                                                                                                                                                                                                                                                                                                                      | S–M  | every design with a breaker `openFraction`, a `shed` fallback or a budget; none of the three shipped scenarios sets one                                           | **Do it.** −41% on a p99 is the unsafe direction, and `retriedWaitMs` already has the machinery.                                                                             |
| ~~4~~  | ~~`exceedance` on a zero-width pair~~ — **LANDED** 2026-09-03 as a log-normal at a p99/p50 of 1.05; nothing in the registry corpus moves, since no shipped scenario contains the one component that declares such a pair                                                                                                                                                                                                                                                                                                                                                                     | S    | `compute.realtime` with a timeout; any target at a full queue                                                                                                     | The tight log-normal; the comment's objection to a step is right and the exponential is the wrong smooth shape.                                                              |
| ~~5~~  | ~~Drop workload sources not in the design from `entryRates`, and raise a `solve.segment-source-missing` finding~~ — **LANDED**, see §4 (P1)                                                                                                                                                                                                                                                                                                                                                                                                                                                  | S    | nothing on valid input                                                                                                                                            | Do it; a defect fix rather than a model change.                                                                                                                              |
| ~~6~~  | ~~`divergenceAt` requires ρ ≥ 1 before it says over-capacity; `did-not-converge` says "loop" only when `cycleNodeIds` is non-empty~~ — **LANDED**, see §4 (P2)                                                                                                                                                                                                                                                                                                                                                                                                                               | S    | unsettled outputs only                                                                                                                                            | Do it.                                                                                                                                                                       |
| ~~7~~  | ~~Per-replica drain, `queueDepth / rpsPerReplica`~~ — **LANDED** 2026-09-03, the per-replica half; 32 figures, all `feed.read-path` at 8× and 12×, no grade moved. The write charge on the drain is NOT part of it — see below                                                                                                                                                                                                                                                                                                                                                               | S    | `feed`'s `posts` at 8×: 169.5 → 103ms; nothing unskewed                                                                                                           | Do it with 1; both are "the queue is per replica".                                                                                                                           |
| ~~19~~ | ~~Charge writes on the DRAIN as well, the other half of item 7 (N5)~~ — **LANDED** 2026-09-03 with the retune, as the write DURATION weighted by the copies one machine's queue holds — and NOT the replication multiplier. The figure in the next column was that multiplier on a per-machine wall clock, doubling the plateau of a store that had declared no write time; the landed form is 1 there, byte-identical on the corpus until `storage.sql` declared one, which takes `checkout.fan-out`'s ledger from 128 to 249ms at a full queue. `design/fix.ts` replays the same drain now | S    | measured 2026-09-03, replication on the drain: `checkout.fan-out`'s headline p50 at 8× nearly doubles, 397ms → 767ms; `ledger`'s queueing 128 → 252ms; 46 figures | The duration, not the copies: a queue is per replica (item 7), so the copies say how full the fleet is and nothing about how fast one machine works through its own backlog. |
| ~~20~~ | ~~A node's headline latency takes the maximum over every segment walked, including ones `carries` keeps off it~~ — **LANDED** 2026-09-03, found by declaring the first write time: `feed.read-path`'s `authors` carries reads only and reported the write's 64ms. The headline and its split read the segments that arrive; a node nothing reaches keeps every segment so an idle card still shows a service time                                                                                                                                                                            | S    | 18 figures, all `authors`; no grade                                                                                                                               | A defect exposed by a number rather than a model change; the walk still answers every pair, because a retry path may need one nothing flows through.                         |
| ~~8~~  | ~~The `queueing` word at 0.7~~ — **LANDED**, see §4: rename the utilisation branch ("busy") and keep "queueing" for the concurrency branch, or derive the threshold from the model (N6)                                                                                                                                                                                                                                                                                                                                                                                                      | S–M  | status on every node between 0.7 and `shedAbove`; several parity pins; the breaking-point rung on wide components                                                 | Rename. A threshold derived from inflation would put the word at ρ ≈ 0.9 on wide components and 0.5 on Redis, which is right and hard to read.                               |
| ~~9~~  | ~~Fan-out retried per call~~ — **LANDED**, see §4 in the wait: apply `q^(1/N)` to the retried total's CDF rather than retry the widened pair (E3)                                                                                                                                                                                                                                                                                                                                                                                                                                            | M    | `checkout.fan-out`'s records edge, roughly −10% p50 / +10% p99                                                                                                    | Do it after 3, which touches the same function.                                                                                                                              |
| ~~10~~ | ~~Quantile-of-sum congestion~~ — **MEASURED, not landed**, see §4c: the fitted service distribution convolved with the two-point-exponential M/M/c wait, read at each track (§1)                                                                                                                                                                                                                                                                                                                                                                                                             | M    | p99 down 5–24% and p50 up 2–8% at ρ ≥ 0.9 on wide components; exact at c = 1; every parity latency above ρ ≈ 0.8                                                  | Worth it; it is the one change that fixes an unsafe-direction number and the safe-direction overstatement at once. Needs its own testbed row.                                |
| 11     | `c` and both Little's Law checks on the mean (N7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | S    | congestion at 0.9 down 0.6–13 points; the registry's `concurrency` floor rises 14–35%                                                                             | Not yet. Unsafe direction, small, and the schema checks would tighten on every component at once.                                                                            |
| ~~12~~ | ~~Report the M/M/c queue on the card~~ — **LANDED as a TIME**, see §4, `L_q = served × E[S] × (inflation − 1)`, beside or instead of the thread-pool overflow (N4)                                                                                                                                                                                                                                                                                                                                                                                                                           | M    | `queueDepth` on every loaded node                                                                                                                                 | Beside, labelled; the two are different queues.                                                                                                                              |
| ~~13~~ | ~~Headline `p95` per segment, then max (P4)~~ — **LANDED** 2026-09-03; eleven figures in the registry corpus, `system.p95` alone, and no scenario grades on it                                                                                                                                                                                                                                                                                                                                                                                                                               | S    | `system.p95` where the p50 and p99 segments differ                                                                                                                | Do it.                                                                                                                                                                       |
| ~~14~~ | ~~Strip `label` and `color` from the workload in `solveKey`~~ — **LANDED**, see §4 (P5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | S    | cache hits only                                                                                                                                                   | Do it.                                                                                                                                                                       |
| ~~15~~ | Short-circuit Erlang-B when `P(wait)` underflows — `compute.realtime`'s 50,000 (N8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | S    | nothing; 100× faster on designs with a realtime node                                                                                                              | **Dropped, measured — see §4.** No exact cut exists.                                                                                                                         |
| 16     | Smooth the p50 reach gate: read the mixture at the median against the node's own quantile (E4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | S    | any design with `share < 0.5` on a slow branch                                                                                                                    | Later; stated as a step and defensible.                                                                                                                                      |
| ~~18~~ | ~~`serviceTimeVariability` reads `toSigma` rather than a hardcoded `2.326`~~ — **LANDED** 2026-09-03; byte-identical on the whole registry corpus, one test fixture by 0.006%                                                                                                                                                                                                                                                                                                                                                                                                                | XS   | one fat-tail fixture by 0.006%; nothing gated at `Cs² = 1`                                                                                                        | Do it; one z-score, spelled once.                                                                                                                                            |
| 17     | A port on `Edge.from` for caches (`misses` \| `all`) (P6); unawaited async loss on a surface (P7); delete or wire `payloadBytes` (P8)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | M    | design questions rather than number moves                                                                                                                         | Scope separately.                                                                                                                                                            |

## 6. What this audit did and did not do

**It opened the app, and that is where N9 came from.** Phase 40's rule is that a unit test checks
a value is passed through and never whether it is worth passing, and 1,926 tests had passed over
a card that said a node was shedding and shedding nothing. Three of the findings here are about
what a reader sees — the `queueing` word, the card's queue figure, and N9 — and only the last was
visible from the code alone once someone looked at a board.

Two things the board also settled, both against my own framing. The `queueing` word is **earned**
at the top of the range and on the blocked branch: the sweep reports "App Server starts queueing ·
46%", which is the concurrency branch doing honest work, and N9's node queues for real at 95%.
The word is thin only in the middle of the range, which argues for moving the utilisation
threshold rather than renaming anything (§5 item 8). And the band between 0.7 and `shedAbove` is
**rarer than the tables suggest** on a real design: upstream caps propagate, so an imported
design's nodes jumped from healthy at half load straight to the shed threshold with nothing in
between.

It did not run the story suite. It did not benchmark anything against a real service; every "sim"
figure is the virtual-clock M/G/c, which is exact for the queue it models and silent about pool
limits, pauses and the ordinary interference a real service has. And it did not re-derive the
scenarios' thresholds, which wait on item 2.
