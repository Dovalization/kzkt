import { buildComponentRegistry } from "kzkt/registry/loader";
import { isConverged } from "kzkt/simulation/output";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { benchWorkload, retriedTree } from "../bench/designs";

import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState, SolveInput } from "kzkt/simulation/output";

/**
 * Pins today's solver output before Milestone 2 step 2 restructures the
 * iteration. Phase 2 step 1b: the only mechanical enforcement
 * the identity constraint (a design with no `retry`/`timeoutMs` produces
 * identical numbers) can have, and the only way to find out whether the
 * relative convergence predicate lands safely rather than merely argued.
 *
 * Every literal below is captured output, not hand-computed — that is the
 * point of a parity test. When a later step changes one on purpose, update it
 * here with the reason recorded in Phase 2, not silently.
 *
 * ── Changes that deliberately moved nothing ─────────────────
 *
 * A write is charged to every replica rather than spread across them, on
 * unsharded datastores only — `writeCostMultiplier`. Every figure below is
 * unchanged for three independent reasons, any one of which would have been
 * enough: this corpus holds no unsharded datastore, `buildDefaultWorkload`
 * declares a single READ request class so there are no writes to charge, and every
 * case runs its store at one replica, where a write has nowhere else to be.
 *
 * `withSolverDefaults` derives `replicaCapacityRps` from `concurrency / hold` when a
 * component states a ceiling in slots and no rate. Every figure below is
 * unchanged, and that is the point: each shipped component states its own rate,
 * and a stated rate always wins, so the derivation is unreachable from this
 * corpus. It exists for components whose capacity is connections rather than
 * requests — see `tests/simulation/node.test.ts`, "a ceiling stated in slots".
 *
 * ── Deliberate moves since the fixed side ───────────────────────────
 *
 * **Three cost weights are a published price rather than a judgement
 * (2026-09-03), and nothing here moved.** `sql-store` went 3.0 to 1.85 and
 * `cache` 0.8 to 1.65, each the vendor's own on-demand hourly rate over
 * the app server's, at the same 2 vCPU machine size in us-east-1 — RDS
 * db.m6i.large at $0.1780 and ElastiCache cache.m7g.large at $0.1580 against
 * EC2 m6i.large at $0.0960, all read from the bulk price list on the day. The
 * app server is unchanged because it is the numeraire. No case in this file
 * grades on cost.
 *
 * In the registry corpus it moves 35 figures, every one of them `costUnits` on
 * a node or the headline: `feed.read-path` down 12.4%, `checkout.fan-out` down
 * 2.7% — its cache rising and its ledger falling nearly cancel — and
 * `ingest.write-path` not at all, since it runs neither component. The only
 * cost objective in the corpus is ingest's, so no grade moves at any rate.
 * **Both old figures were wrong in opposite directions**: a managed relational
 * instance is under twice a plain one of the same size rather than three times,
 * and managed Redis costs MORE than the app server whose reads it absorbs
 * rather than less, because what is being rented is memory.
 *
 * **The corpus retune (2026-09-03): `sql-store` declares a write at twice a
 * read, and `checkout.fan-out`'s mix flips to 35% orders. Nothing here moved**
 * — no case in this file uses `sql-store`, and none declares a write
 * request class. In the registry corpus the two together move 700 figures, every one
 * of them `checkout.fan-out`: it rests at 117ms rather than 89, is quiet at 4×
 * with the ledger at 89.9% against a 90% threshold, and comes apart from 4.5×
 * — 6× goes from 492ms and 19% errors to 910ms and 17%, 8× from 495ms and 71%
 * to 917ms and 68%. The p99 near 900ms is the ledger's queue of commits
 * draining at a write's pace. The write time alone, on the old mix, failed
 * the 4× rung (the ledger at 162% by 2.5×); the mix restores the authored
 * shape, and it was the number that was wrong.
 * scope-corpus-retune
 *
 * **A node's headline latency is over the request classes that reach it
 * (2026-09-03), and nothing here moved.** The walk answers every (node,
 * request class) pair and the card took the maximum over all of them, so a request class
 * `carries` keeps off a node could own its figure. Harmless while every
 * request class saw one service time at a node; with `sql-store` declaring a
 * write time, `feed.read-path`'s `authors` — reads only, by `carries` —
 * reported the write's 64ms. Eighteen figures in the registry corpus, all that
 * node, and no grade. Every case here declares one request class, which reaches
 * everything it is walked at. scope-simulation-audit §5
 * item 20
 *
 * **A full queue drains at the pace of the writes in it (2026-09-03), and
 * nothing here moved.** The drain read `queueDepth ÷ replicaCapacityRps` as if
 * every queued request were a read; it is stretched now by how much longer
 * the average request in ONE machine's queue takes — the write DURATION,
 * weighted by the copies that hold it, and deliberately not the replication
 * multiplier, which says how full a fleet is and nothing about one machine's
 * wall clock. Charging the copies too was measured first: 46 figures, all
 * `checkout.fan-out`, its headline p50 at 8× from 397 to 767ms on a store
 * that had declared no write time. The landed form is 1 for every such store,
 * so the registry corpus was byte-identical until `sql-store` declared one
 * above. Every case here declares a single READ request class, where the ratio is 1
 * by construction. `design/fix.ts` replays the same drain now: it had kept the
 * fleet-sized queue over the reachable rate that the walk gave up the same
 * day, and a charge with no duration axis.
 * scope-simulation-audit N5, §5 item 19
 *
 * **A bounded queue drains at one replica's rate, not the fleet's reachable
 * rate (2026-09-03), and nothing here moved.** `queueDepth × replicas ÷
 * effectiveRps` cancelled to `queueDepth ÷ replicaCapacityRps` everywhere the two
 * rates agree, which is everywhere unskewed — and this corpus holds no sharded
 * store with a skewed key, the same reason `writeCostMultiplier` and the hot
 * shard's ceiling left it untouched. In the registry corpus it moves 32
 * figures, all of them `feed.read-path` at 8× and 12×: `posts` from 169.5ms to
 * 103.3ms, the headline p50 from 168.5 to 102.3 and the p99 from 228.5 to
 * 219.0. That scenario's p99 objective is 200ms, so it fails at 8× before and
 * after and no grade moves with it.
 * scope-simulation-audit N5, §5 item 7
 *
 * **The headline `p95` is fitted per request class rather than across them
 * (2026-09-03), and nothing here moved.** `system.p50` and `system.p99` each
 * take their own maximum, so on a design where different request classes own them a
 * single log-normal fitted to that pair described neither population. Every
 * case below declares one request class through `buildDefaultWorkload`, where the
 * two owners cannot differ and the fit is the same fit. In the registry corpus
 * it moves `system.p95` on eleven of 6,762 settled figures and nothing else —
 * `feed.read-path` by up to 16%, `checkout.fan-out` by up to 1% — and no
 * scenario grades on `p95`, so no SLO crossing moves with it.
 * scope-simulation-audit P4, §5 item 13
 *
 * **`serviceTimeVariability` reads `toSigma` rather than a hardcoded `2.326`
 * (2026-09-03), and nothing here moved.** The two spellings of `Z99` differ by
 * 1.5 × 10⁻⁴, which moves `Cs²` by 0.03% to 0.12% depending on how wide the
 * tail is. It reaches no figure in this corpus, and no figure in the registry
 * corpus either — all 6,762 settled numbers across the four scenarios at seven
 * traffic factors are byte-identical, because not one shipped `serviceTimeMs`
 * is measured or `benchmarked`, so every `Cs²` is floored at exponential
 * before the z-score can matter. The single figure that moved anywhere is
 * `tests/simulation/solve.test.ts`'s shedder fixture, the one place a fat tail is
 * declared: 127.255196816606 to 127.2472105654592.
 * scope-simulation-audit §5 item 18
 *
 * **The retried wait's bisection went from 32 to 20 halvings (2026-09-03), and
 * nothing here moved at the resolution it is fixed at.** The search resolves a
 * bracket of seconds to microseconds now rather than nanoseconds — the
 * `normalCdf` underneath has an error of 7.5 × 10⁻⁸, so the extra twelve
 * halvings were resolving below it, and they were most of what a retried
 * design cost per round. `checkout.fan-out` moved by 18 parts per million at
 * every rung, on `waitMs` alone; every design without a live retry is
 * byte-identical. The bisection then became a safeguarded Newton search to
 * the same tolerance, the same day: it lands within 5 × 10⁻⁶% of where
 * thirty-two halvings did, and nothing here moved at all. The search then
 * started from the heaviest component's quantile instead of the bracket's
 * midpoint — within 2 × 10⁻⁹% on this corpus, and again nothing moved.
 * scope-solver-performance
 *
 * **A hot shard's ceiling became the machine it lives on (2026-08-31), and
 * nothing here moved.** `toCapacity` took one shard's ceiling as
 * `evenKeyRps / shards` — the fleet's throughput split evenly among
 * partitions — which is the same number wherever the leader bound binds and
 * wrong wherever there are more partitions than machines. This corpus is
 * untouched for the reason it was untouched by `writeCostMultiplier`: it holds
 * no sharded datastore with a skewed key, so `hottestShardShare` is 1 at every
 * node in it and both forms reduce to `evenKeyRps`.
 *
 * What DID move is one node in the registry — `feed.read-path`'s `posts`, from
 * 6,761 to 13,521 rps — and the scenario around it, because its lesson had been
 * resting on the store being reported at half strength. The full derivation,
 * the blast radius across every starter and golden file, and the two repairs
 * ruled out on the way are in scope-sharding.
 *
 * **Nothing here moved for the retried-wait convolution (2026-08-31), and that
 * is the fixture rather than the change.** `edgeWaitMs` stopped multiplying a
 * mean attempt count by a quantile and now inverts the mixture of per-attempt
 * sums — but every design below either declares no retry or drives no failure,
 * and `isRetried` returns false for both, which routes them down the exact
 * expression they always took. Where the corpus DOES retry, it moved:
 * `checkout.fan-out` at 8x went 481.6 to 470.1ms and at 16x 508.5 to 512.5,
 * with `errorRate` identical at every rung — the wait changed, not the
 * failure. scope-solver-opportunities has the measurements.
 *
 * `queueDepth`, six values, at the math audit. Two corrections landed on the
 * same line and nothing else in this file moved:
 *
 *  - Little's Law now takes the SERVED rate. A request shed at admission is
 *    refused rather than held, so counting offered had the store at 8× holding
 *    48,000 when it was serving 12,000.
 *  - The depth is capped by the queue the component declares. `Baseline`
 *    has said "bounded queue, overflow → rejection" since Phase 0 and nothing
 *    read it, so a store declaring 1,024 reported 57,344 waiting.
 *
 * That `latencyMs`, `utilisation` and every `status` were untouched by those two
 * is the useful part: they reach occupancy and nothing else.
 *
 * `throughputRps`, at the same audit. `shedAbove` is described by `Baseline` as
 * the utilisation where a component "begins shedding rather than queueing", and
 * nothing behaved: a store declaring `0.9` reported `shedding` from 90% while
 * serving every request. A shedder refuses work BEFORE saturation on purpose,
 * so the accepted rate is now the shed threshold — the nosql store serves
 * 10,800 rather than 12,000, which is its declared 90%. The cycle's offered
 * figures move with it, because less served upstream is less offered
 * downstream, and it still settles.
 *
 * `latencyMs` past the shed threshold, at the second audit. Two bounds landed
 * together and every over-capacity latency moved; every fixed point —
 * offered, served, utilisation, status — held to the last digit:
 *
 *  - Congestion now runs on the SERVED rate. Shedding exists to keep the
 *    survivors' queue bounded, and dividing offered by capacity charged them
 *    the full clamp anyway — the store at 4× read 1,200ms as if its admission
 *    control did nothing. Served can never exceed `shedAbove × capacity`, so
 *    a shedder's congestion plateaus at its own declared threshold.
 *  - A bounded queue cannot hold more wait than its own drain time —
 *    `queueDepth × replicas ÷ effectiveRps`, on top of the service time. The
 *    saturation plateau is now a number the contributor stated (the store:
 *    18ms + 1,024/12,000s ≈ 103ms) rather than the end of the 1/(1−ρ) clamp,
 *    and identical latency at 2× and 4× is what a full bounded queue does:
 *    latency saturates, loss grows.
 *
 * **Congestion stopped assuming one server (2026-09-01), and this is the
 * largest move this file has ever taken.** The factor was `1/(1−ρ)` —
 * the M/M/1 wait, which is the wait for a queue with ONE server. Every
 * component in the registry holds 15 to 200 requests at once by its own
 * arithmetic (`replicaCapacityRps × p50`, Little's Law at capacity), and at that
 * width a queue barely forms until it is nearly full. Simulated per component,
 * the old factor's p99 error ran **+96% to +1920%**; the replacement's runs
 * **−2% to +40%**. scope-queueing-discipline has the
 * derivation, the testbeds, and the three defences of the single-server
 * reading that were tried and measured away.
 *
 * The store is the clearest reading of it. Below saturation its latency is now
 * its own p99 and nothing more — 18ms at 0.5×, 1× and 1.5×, where it used to
 * read 24, 36 and 72 as `1/(1−ρ)` scaled it. A 36-way store at 75% does not
 * queue, and the three numbers it used to report were the model's error rather
 * than the store's behaviour.
 *
 * **Three things did NOT move, and each is worth knowing.** Every offered,
 * served and utilisation figure is identical to the last digit: congestion
 * reaches latency and occupancy, never load. The saturated store still
 * plateaus at 103.33ms, because a full bounded queue's drain time is stated
 * rather than inferred — see `walkNode`, where that had to become an explicit
 * branch, since the old `min(service × congestion, service + drain)` only ever
 * reached the drain because `1/(1−ρ)` ran away to 66×. And the capped cycle
 * still settles, still reports its wait as unbounded, and still fires the same
 * finding.
 *
 * What moved besides latency is one status. `api` at 4× reads `queueing`
 * rather than `healthy`: its own utilisation is 44%, its store is saturated,
 * and it now holds 85 requests past its slots waiting on it. That is the
 * blocked-not-busy signal appearing where it was previously masked — the old
 * model gave the same node so much latency of its own that occupancy never
 * distinguished the two.
 *
 * Every caller latency in this file, at the same audit: a fanned-out edge
 * waits for the slowest of its N parallel calls, and the chain fans out ×3.
 * The wait is the target's own two walked quantiles requantiled at q^(1/N) —
 * `quantiles.ts`'s `maxOfN` — so at 1× the api's wait on the store went from
 * the store's p99 (36ms) to the slowest-of-three's (48.4ms). Fan-out already
 * multiplied load and failure; latency was the one axis it left untouched,
 * and `fanout: 1` reproduces the old numbers exactly.
 *
 * Every `queueDepth`, and the api's status at 4×, at the same audit. Little's
 * Law is a statement about the MEAN, and occupancy was `served × p99` — an
 * overstatement by the width of the tail, ~4.6× under the model's own fit.
 * The mean now comes from the two walked tracks through `toMean`, so
 * `queueing` fires when the workers are actually occupied: the api at 4×
 * held ~494 requests against 768 slots and was never blocked — it read
 * `queueing` only through the inflation, and is `healthy` now. At 8× it
 * holds ~2,384 against 768 and queues for real.
 *
 * **A write is charged where it BEHAVES, not only where it is displayed
 * (2026-09-01), and nothing here moves.** `writeCostMultiplier` reached
 * `NodeState.utilisation` and `status` and stopped: `servedFraction` and the
 * walk both divided uncharged rates by capacity, so an unsharded store the
 * face reported at 300% served every request, queued nothing, and still fired
 * every rule keyed on `saturated`. All three now read one charged number
 * (`chargedLoad`).
 *
 * Unchanged here for the reason the multiplier itself was: this corpus holds no
 * unsharded datastore, `buildDefaultWorkload` declares a single READ request class
 * so there are no writes to charge, and every case runs its store at one
 * replica, where a write has nowhere else to be. Where the corpus DOES write,
 * it moves — `checkout.fan-out`'s `ledger` sheds from 6x rather than serving
 * every request at 122% utilisation, and the scenario's cliff moves from
 * between 6x and 8x to between 4x and 6x. `tests/simulation/solve.test.ts` has the
 * isolated pair: the same store offered 8,000 rps serves 7,200 as reads and
 * 3,600 as writes.
 *
 * **The bounded queue fills at CAPACITY, not at the shed threshold
 * (2026-09-01), and nothing here moves either.** `walkNode` read "anything is
 * being refused" as a full queue, which every component reaches at its own
 * `shedAbove` of 0.9 to 0.99 — so the drain plateau landed on a node turning
 * away two requests in a thousand, and every scenario stepped 2x to 6x there
 * (1,047x on the stream, whose queue holds a million). `shedAbove` is defined
 * as the point a component sheds RATHER THAN queueing, so the admitted traffic
 * is what the shedder protects; capacity is what fills a queue.
 *
 * Every design in this file declares `shedAbove: 1` by default, where the two
 * readings coincide — a node that sheds at all is at capacity — so the change
 * is unreachable from here by construction. In the corpus it moves exactly one
 * number: `checkout.fan-out` at 6x, p99 159.6 to 89.1 and p50 107.4 to 20.3,
 * with `records` shedding 48 requests of 21,648 and no longer charged a full
 * queue for it. scope-simulation-audit §2.
 *
 * **The status stopped speaking for throughput (2026-09-01), and ONE status in
 * this file moves.** `toStatus` marked a node `queueing` on
 * `utilisation >= 0.7 OR inFlightRatio >= 1`. The first half is gone: the
 * threshold was calibrated when congestion at 0.7 was 3.3×, and under a model
 * that knows a component's parallelism it is 1.00 to 1.05 — so the word
 * promised a queue that was not there, and a real board read `Queueing` beside
 * `Queued 0`. The store here at 1.5× is 75% full, inflates its tail by 0.7%,
 * sheds nothing and holds nothing, and reads `healthy` now. Every number beside
 * it — offered, served, utilisation, latency, queue depth — is unchanged.
 *
 * Across the whole corpus four node-rungs moved, no rule finding moved, and two
 * breaking points disappeared naming nodes that never shed at any rung. What it
 * costs is stated where the branch was: between 70% and its own shed threshold
 * a node reads `healthy` while its tail runs up to 1.4× its declared one, and
 * the gauge, its `shedAbove` tick and the p99 are what carry that instead.
 * scope-simulation-audit N6.
 *
 * ── A deliberate move that moves nothing here, recorded anyway ──
 *
 * A cache no longer absorbs a WRITE request class: `forwardedFraction` returns 1
 * for one, so every write reaches the store behind it. `cache.yaml` has
 * claimed exactly that since it was written — "Does NOT help writes" — while
 * the model absorbed every request class at the read hit rate.
 *
 * Nothing in this file moves, and that is the property worth fixing rather
 * than a symptom of the change being inert: `RequestClass.kind` is optional
 * and absent means read, so every workload authored before it — including
 * this file's `buildDefaultWorkload` — is unaffected to the last digit. The
 * move is real and is exercised in `tests/simulation/solve.test.ts`, where a half-write
 * workload puts 1,150 rps on a store that a request-class-blind cache left at 300.
 *
 * Occupancy is the second of the same shape. Little's Law now sums over
 * request classes — `L = Σ λ_c W_c` — where it paired the TOTAL served rate with the
 * WORST request class's wait, so a slow request class carrying a tenth of the traffic
 * charged its wait to all of it. A one-term sum is exactly the old product,
 * so every `queueDepth` and every `status` here is unchanged;
 * `tests/simulation/solve.test.ts` holds a store's load fixed and varies only the mix,
 * where the two forms differ by 2× and the scalar one returned the all-slow
 * number exactly.
 *
 * ── Phase 5, steps 3 and 4: fallbacks and breakers, and what moved here (nothing) ──
 *
 * `fallback` attenuates a residual and `circuitBreaker.openShare` discounts
 * load and wait and adds a residual of its own — both are opt-in per edge, and
 * no fixture in this file declares either. `NodePin` doesn't carry cost either,
 * so the registry's `costUnits` rollout (step 0) has nothing here to move —
 * cost is a reading over the settled design, never a term the fixed point
 * feeds back into. All three are exercised where they belong instead:
 * `tests/simulation/solve.test.ts`'s "retries and timeouts" and "circuit breakers" suites
 * assert the numbers move in the direction each name claims, and its "cost"
 * suite covers `system.costUnits`. This is the re-pin Phase 5
 * calls for at the close of step 5 — recorded once both moves had landed,
 * naming both, per the convention above: a design with no `fallback` and no
 * `openShare` produces the numbers it always has, to the last digit.
 *
 * ── Phase 56, step 2: a full thread pool caps what its node serves (signed off 2026-12-07) ──
 *
 * A node with a thread pool serves at most its threads over its mean hold, and
 * the hold includes the wait on everything it calls synchronously. Before this,
 * a pool full of waits served whatever it was offered: the event simulation's
 * `held-slots` row read +313% answered, and is now −0.2%.
 *
 * Two cases here move, and they are the two where the api's pool fills. At 4×
 * the api is offered 8000 rps and serves 6202: its threads are held by the
 * store's 103 ms, so it cannot start more. The store is offered 18607 rps where
 * it was offered 24000, the client's p99 goes from 151 to 664 ms and its error
 * rate to 85%. At 8× the api serves the same 6202 of 16000, at 92% errors. The
 * store's latency goes from 103.3 to 120.6 ms: a full node's request waits for
 * a free place, threads over rate less its mean own work (decision 1). 0.5× to
 * 1.5× do not move, because no pool fills there.
 *
 * Across the registry corpus, the 10 shipped designs at 9 rungs: nothing moves
 * at 1×, 53 of 90 solves move above it, at 372 node-rungs, with 106 status
 * changes. Most are a store behind a full caller going from saturated to
 * healthy or shedding, and the caller going to queueing. No design's first
 * break changes its rung; checkout-sync's moves from Payments to the Checkout
 * API in front of it. Every solve settles, two oscillating filler solves
 * included, in 275 rounds where it took 583, and in 174 ms where it took 426.
 *
 * What it costs: the wait on parallel calls is the slowest call's, so a full
 * pool with three parallel calls answers 26% more than the event simulation.
 * The number pass repairs it.
 *
 * ── Phase 56, step 2: the fixed point of a retried tree (signed off 2026-12-07) ──
 *
 * A tree with three attempts and a 200 ms timeout on each call has more than
 * one fixed point once a thread pool has a ceiling. The first build of step 2
 * took the retry storm at 2× and above: on 51 nodes the root answered 4136 rps
 * and its first child stood at its ceiling with 26% errors, in 26 rounds, and
 * 251 nodes at 2× did not settle. The build that lands asks each node for its
 * ceiling at the load its callers send under their own ceilings, and takes
 * the other one: the root at its ceiling (8933 rps on 51 nodes, 7124 rps on
 * 251), each node below it healthy, 5 or 6 rounds, the same answer at each rung.
 *
 * The product owner signed that off on the event simulation: 51 services with
 * parallel calls, 60 s at 10000 rps and 30 s at 20000 rps, show the root at its
 * ceiling, each child at 0.0–0.1% errors and no storm. That is one design, two
 * seeds, one request class and a client that does not retry. The event simulation's
 * root answers about 6800 rps where the figure here is 8933, and the sign-off
 * does not cover that level. The same sign-off covers what the change moves in
 * the registry corpus against the first build: 0.011 points of error rate at
 * most, and no status. No shipped design has two fixed points, which is why the
 * trees are pinned here.
 *
 * ── Phase 56, step 2: callers that share a store wait in one queue (signed off 2026-12-07) ──
 *
 * The search took the callers of a store one by one, so the first caller took
 * the store's step and the next caller got what was left. Now each call to a
 * store at its step waits the same time in its queue. That wait cannot pass
 * the wait of the full queue: its drain time and the wait for a free thread.
 * Two full pools that share one store then serve 0.07% below the exact
 * closed-network rates, at 128/128, 512/128 and 32/128 threads. That is the
 * margin a ceiling keeps below a step.
 *
 * A ceiling on a step now closes on a queue within the margin of filling. With
 * no such queue, it closes on the fullest full queue. Before, it closed on the
 * queue nearest its switch, at any distance. On `checkout.fan-out` at 16× that
 * turned the shared wait on and off between rounds, and a storm start took 39
 * rounds. It takes 16.
 *
 * Nothing in this file moves. In the registry corpus two designs move:
 *
 * - `checkout.fan-out` from 6×. The history cache waits in the ledger's queue
 *   as orders does, so its p99 goes from 43 to 246 ms at 6× and to 296 ms at
 *   8×. At 8× the client's p99 goes from 774 to 1399 ms, and the ledger goes
 *   from shedding to saturated. Orders serves 6.4% less at 12× and 1.3% less
 *   at 16×.
 * - `checkout-queued` from 3×. Checkout serves 2970 rps where it served 2579,
 *   and the worker serves 453 where it served 610. At 8× the gateway goes from
 *   healthy to queueing.
 *
 * Every solve settles, in 640 rounds where it took 643, and in 16 at most where
 * it took 33.
 *
 * ── Correctly rounded exp, log and pow (signed off 2026-12-08) ──
 *
 * The solver calls the functions of `correctly-rounded.ts` in place of
 * `Math.exp`, `Math.log` and `**`, so each engine gives the same bits. Nothing
 * in this file moves. In the same-figures snapshot 55,335 numbers move, in
 * `checkout.fan-out` and the retried bench trees only. The largest move is
 * 2 × 10⁻⁹ relative, and no status, breaking point or recovery figure moves.
 *
 * An attempt on a pair with equal quantiles is a constant now. Its variance
 * was a rounding remainder that differed between engines, and in Chromium it
 * gave a median of 200 ms behind a shed fallback where the answer is 0. That
 * moves no number in the snapshot. scope-correctly-rounded §6
 *
 * ── Phase 56: servers counted from the mean service time (signed off 2026-12-08) ──
 *
 * A component that declares no `parallelServers` counts its servers as its
 * rate times the mean of its service time, where it counted them at the
 * median. The event simulation counts them from the mean. A rate that comes
 * from the threads keeps the threads as its count, and `contendedShare` still
 * divides by the median count, so the Redis cache and the key-value store do
 * not move. Both Little's Law checks of the registry read the mean as well.
 *
 * In this file the db of the chain moves the most: 18.13 → 18.06 ms at 1.5×,
 * 0.44%. The retried trees settle at 8957 rps on 51 nodes and 7125 rps on 251,
 * where they settled at 8933 and 7124. In the error table of MODEL.md §9, 11
 * rows change and 6 move by more than their tolerance. No figure moves away
 * from the event simulation by more than 0.73 of a point. `narrow-pool-12`
 * stops refusing, and its p50 goes from 4,419 ms to 76, where the event
 * simulation measures 60. Item 24 of §8 stays open.
 *
 * In the same-figures snapshot 7,358 of 520,527 values move by more than 1%,
 * and no status moves. Each latency that moves falls, by 1.1% to 6.3%. In the
 * retried bench trees 18 error rates rise by 2% or less, and 3 solves take
 * more rounds.
 *
 * ── Phase 56: a scaler with no fixed point keeps the larger fleet (signed off 2026-12-08) ──
 *
 * A solve that ends `oscillating` with a scaler that rose and then fell solves
 * again from where it stopped, with that scaler's most replicas as its floor.
 * A real scaler with a lower threshold to scale in holds the same fleet.
 * MODEL.md §8 item 30.
 *
 * Only a solve that did not settle can change, and nothing in this file moves.
 * The same-figures snapshot and the sign-off harness do not move. Of 1,552
 * adversarial solves of two autoscaled shapes, one changes: the chain at
 * 0.54×, where the store goes from shedding on one replica to healthy on two,
 * in 67 rounds. A sweep of that chain at three timeouts, from 0.3× to 4× in
 * steps of 0.001, settles all 58 solves that ended `oscillating`. Three
 * solves still end `unfinished`, as they did before: the load climbs slowly
 * with no step, and the rule does not read them.
 *
 * The rule takes one more pass and no more (signed off 2026-12-08). As first
 * landed it solved again for each new floor. `checkout.fan-out` with `orders`
 * at 16 replicas oscillates from 6.25×, and a fleet rises and falls on the
 * way, so those solves took 192 rounds. A floor does not settle them. The
 * scaler of `orders` is necessary and its fleet stays at 16, which an earlier
 * form of this note called "not a scaler" (MODEL.md §8 item 31). Now a floor
 * is kept only where it settles the solve. The 32 solves of that design give
 * the figures they gave before the rule, in 128 rounds at most. The 58 solves
 * of the sweep still settle, in 67 rounds at most. Nothing in this file, the
 * same-figures snapshot, the sign-off harness or the adversarial solves moves.
 *
 * The floor reads the last half of the pass (signed off 2026-12-08). As landed
 * it read the full pass from the first rise of a scaler, and the first rounds
 * of a pass are the solve on its way to the step. `checkout.fan-out` with the
 * ledger at 4 replicas gave the mailer 7 or 8 replicas from 14.25×, where its
 * load asks for 6 and its fleet moved in the first half only. The change
 * moves 160 solves of the one-edit sweep by 0.37% or less, and no status or
 * outcome. Nothing in this file, the same-figures snapshot, the sign-off
 * harness or `autoscale-step.ts` moves, and `scaler-chain-sweep.ts` gives the
 * same 11,103 solves of the chain at three timeouts.
 *
 * ── Phase 56: the ceiling search has no shortcut (signed off 2026-12-08) ──
 *
 * Before a round searched for a ceiling, one walk at the highest loads of the
 * round cleared each pool that kept up there. That walk gave each node the
 * rate its callers send as the rate it serves, so a store that sheds had no
 * failures in it and the hold of its caller lost the retries. A pool it
 * cleared then served more than its threads let through. The walk is gone,
 * and each pool takes the search. MODEL.md §8 item 31.
 *
 * `checkout.fan-out` with `orders` at 16 replicas and no scaler settled with
 * `orders` at up to 9,600 rps, from 6.25× to 8×, where 2,048 threads at the
 * settled hold let through 4,090 to 5,563. It now holds 7,206 rps from 6.25×.
 * With the scaler of the starter that design ended `oscillating` at those
 * levels, which the note above gives to the scaler. It now settles on the
 * same figures as the fixed fleet, and the headroom reads the break of
 * `orders` at 6.25× in place of 7×.
 *
 * Nothing in this file, the same-figures snapshot, the sign-off harness or
 * the adversarial solves moves. `one-edit-sweep.ts` solves 189 designs, each
 * one edit of a starter, at 96 traffic levels. Of its 18,144 solves 125 move,
 * all in `checkout.fan-out`: 96 settle before and after on other figures, 27
 * settle that did not, one stops settling (`orders` at 8 replicas with no
 * scaler, at 4.75×) and one settles on neither side. The solves that do not
 * settle go from 95 to 69. The bench trees solve 12% faster.
 *
 * ── Phase 56: a solve with no steady state at a full shared node takes a last pass (signed off 2026-12-08) ──
 *
 * A pass after the ceiling search gives the callers of one node one wait in
 * its queue. Where they fill the node at the wait of its full queue, the pass
 * has no wait to find. It gives each caller a rate from a hold that it reads
 * at the loads of the round, and the search reads that hold at the loads that
 * the rate of the caller sends. Across a step the two do not agree, and no
 * load is a fixed point. MODEL.md §8 item 32.
 *
 * A solve that ends `oscillating`, where such a node held a caller back, now
 * solves once more from its start. In that last pass the caller keeps the
 * ceiling of its search. The pass comes after the pass with the floors, and
 * it is kept only where it settles the solve. So only a solve that does not
 * settle can change.
 *
 * Nothing in this file, the same-figures snapshot or the sign-off harness
 * moves. Of the 18,144 solves of `one-edit-sweep.ts`, 68 settle that did not,
 * all in `checkout.fan-out`, in 78 rounds or in 142 to 145. No solve that
 * settled before moves. With `edge` at 8 replicas, `orders` serves 6,994 rps
 * at 21×, 7,050 rps from 21.25× to 22.75× and 7,206 rps at 23×. The solves
 * that do not settle go from 69 to 1. That one ends `unfinished`, and the
 * rule does not read it.
 *
 * The same rule in each solve was measured and not taken. It moves 2,914
 * solves of the sweep that settle, and no row of the event simulation says
 * which figures at a full shared node are right.
 *
 * ── Phase 56: a thread pool is a closed network (signed off 2026-12-09) ──
 *
 * The thread pool of a replica is a closed network of its threads on its
 * servers. Its ceiling is its threads over the effective holding time, which
 * counts the wait for a server inside the threads. Below that limit a request
 * waits for a thread: the pool wait. A node with 64 places or fewer above its
 * servers is a shallow buffer, which drops a share below its rate. Each node
 * has its own α. A floor goes first to the fleets that no other floored fleet
 * sends load to. A node at the limit of its pool shows `queueing`. MODEL.md
 * §1.7, §2.1 and §4, and §8 items 24, 25, 28 and 33. Seven patches in
 * `docs/evidence/testbeds/concurrency-ceiling/` are the change, in this
 * order: `closed-network-prototype`, `per-node-damping`, `full-pool-wait`,
 * `floor-callers-first`, `full-pool-status`, `fractional-servers` and
 * `short-room-full-wait`.
 *
 * In this file the chain at 4× and 8× moves by 7 × 10⁻⁶ ms or less, and the
 * two levels now give one answer. The root of the retried tree serves
 * 8,429 rps on 51 nodes and 5,883 rps on 251, where it served 8,957 and
 * 7,125. Each solve settles, and each rung gives one answer. The relation
 * tests of item 24 hold.
 *
 * In the error table of MODEL.md §9, 6 rows change, each by more than its
 * tolerance. `narrow-pool` goes from +15,348% to +11% on the p50, and
 * `held-threads` from +4,027% to +56%. The p99 near the limit of a pool errs
 * in both directions, from −29% to +61% on its rise, and §8 item 35 has the
 * bound. `shared-store-unequal`, item 26, does not move.
 *
 * Of the 23,520 solves of `one-edit-sweep.ts`, 7,041 move, and no solve
 * changes between settled and not settled. 49 do not settle, before and
 * after. 106 statuses move, each the CDN of `feed.read-path` from `healthy`
 * to `queueing` at the limit of its pool. 86 fleets move, each the mailer of
 * `checkout.fan-out` with 1 replica fewer. A served rate moves by −2.30% to
 * +0.62%. 1,546 p99 figures rise by more than 10%, by 264% at most, where a
 * saturated store holds the threads of `feed` near their limit. The most
 * rounds of a solve go from 146 to 205.
 *
 * ── Phase 56: a refused call holds no thread of its caller (signed off 2026-12-09) ──
 *
 * A call with one attempt that its target refuses returns at once. The hold
 * of the caller counts it at the wait of the other calls of the request, and
 * not at the wait of the target. MODEL.md §1.7 and §8 item 26. The product
 * owner signed off the figures below on 2026-12-09.
 *
 * In this file the chain at 4× and 8× moves. The api serves each request,
 * 8,000 and 16,000 rps, where it served 6,202 rps at both levels, and it is
 * `healthy` where it was `queueing`. The latency of the client goes from
 * 664 ms to 168 ms at 4× and 172 ms at 8×.
 *
 * In the error table of MODEL.md §9, 3 rows change. `shared-store-narrow, b`
 * goes from −13% to −9% on the p50. In `shared-store-unequal` each caller
 * answers 10% less than the event simulation, which is the shed threshold.
 * `a` goes from 0% to −10.3%, and the product owner accepted that. `b` goes
 * from −21% to −10%, and from +101% to 0% on the p50.
 *
 * The sign-off harness moves 43 statuses. 28 callers go from `queueing` to
 * `healthy`. In the other 15, the node behind gets the traffic that its
 * caller refused before. Of the 23,520 solves of `one-edit-sweep.ts`, 12,570
 * move. 41 stay unsettled, 34 stop settling and 8 start to settle, so 75 do
 * not settle where 49 did. Each of the 576 solves of the starters as shipped
 * settles. 71 served rates now fall as the traffic rises, and 10 do not fall
 * any more. The largest new fall is a second steady state of
 * `feed.read-path` with `posts` at a tenth of its rate, at 13.5×.
 * `pnpm check:engines` finds no difference. Thirteen tests that pinned the
 * defect are rewritten, in this file and five others.
 *
 * **The importers write a uniform fan-out as the bare value (2026-12-11), and
 * nothing in this file moved.** The old form, `{ byRequestClass: { default: x } }`,
 * names a request class with the id `default`, and only the default workload has
 * one. Under a workload with other request class ids, such as the scenario
 * workloads, that fan-out read as 1. The bare value reaches each request class, as
 * FORMAT §5.8 says a writer should write it.
 *
 * What moves: an OpenTelemetry import with a measured fan-out other than 1,
 * once its workload has a request class that is not named `default`, for example
 * after a user changes the request classes.
 * `tests/design/otel-import-traces.test.ts` pins it, and the test fails on the old
 * importer.
 *
 * What does not move: an import under the default workload, a Kubernetes
 * import, which always writes 1, and the registry corpus, which has no import.
 * For the six scenario workloads at five traffic factors, 30 solves, a fan-out
 * of 2.5 in the old form solves as a fan-out of 1. The product owner signed
 * this off on 2026-12-11, item 84.
 *
 * ── Phase 66: a node at its stated rate limit refuses the rest (signed off 2026-12-13) ──
 *
 * A node can state `rateLimitRps`. It lets in the requests up to the limit and
 * refuses the others at once, with no wait. MODEL.md §1.8. Nothing in this file
 * moved: a design that states no limit goes through the same arithmetic, and the
 * output of `one-edit-sweep.ts` at the solver commit was the same byte for byte.
 *
 * Two rows are new in the error table of MODEL.md §9, and the product owner
 * signed them off on 2026-12-13. `rate-limit` is 0% answered, +0.13 points of
 * errors, −7% on the p50 and +30% on the p99. With no limit the same design is
 * −7% and +32%, so the limit adds no error of its own. `rate-limit-retried` is
 * 0%, +0.06, +15% and +54%. The board charges each refused attempt at the wait
 * of the target, MODEL.md §8 item 26.
 *
 * ── Phase 66: refusals land on their class, and a fleet is sized on what gets in (signed off 2026-12-13) ──
 *
 * A limit for each request class puts its refusals on the class that it limits.
 * The error rate, the hold of the caller and the retries of each class read the
 * share of that class. Before, the board blended one share across every class.
 * An autoscaler sizes the fleet on the conforming rate, so a refused request adds
 * no replica and no cost. MODEL.md §1.8.
 *
 * Nothing in this file moved. No design here states a rate limit. The output of
 * `one-edit-sweep.ts` and `one-edit-fleets.mts` was the same byte for byte. The
 * bench trees and the corpus starters at eight traffic factors did not move. A
 * limit for all traffic on a fixed fleet also solves as before.
 *
 * One design moved: the golden `maximal.design.yaml`, which has a limit for each
 * class and an autoscaler. At 1× its node `zeta` ran 24 replicas and now runs 3,
 * and its cost goes from 24 to 3. The error rate of `read` goes from 0.9974 to
 * 0.0005, and that of `write` from 0.9974 to 0.9981. Its error rate over all
 * classes did not move. The product owner signed off on moves to designs with a
 * limit for each class, or with a limit and an autoscaler, on 2026-12-13.
 *
 * ── A pool search is not skipped across a scaler step (signed off 2026-12-13) ──
 *
 * A trial of the ceiling search asks a callee for a rate `STEP_MARGIN` above
 * the rate that it tests. Where a scaler step of the callee is in that margin,
 * the trial gives the callee a replica that it does not have at the lower
 * rate. The callee then looked clear, and its own pool search did not run.
 * Now a callee that its scaler grew inside the margin keeps its own search.
 * MODEL.md §10.3.
 *
 * What moved: `ingest.write-path` from 3.847× to 3.850×, a band 0.1% wide
 * below the scaler step of `ingest`. The p50 there went from 298.6 ms to
 * 411.3 ms, the value just below the band. In the band, `ingest` served all
 * of its offered rate and also read `queueing` with a backlog. Now its pool
 * holds it at 19,576 rps.
 *
 * Nothing else moved: `signoff.ts`, the same-figures snapshot,
 * `one-edit-sweep.ts` (23,520 solves), `one-edit-fleets.ts`, the eight board
 * testbeds, and nine offsets around each scaler step of the starters and the
 * complex fixtures. The product owner signed this off on 2026-12-13.
 *
 * ── Phase 66: a refused request fills no queue that callers wait in (signed off 2026-12-14) ──
 *
 * The search for a pool ceiling and the shared wait charge a limited node for
 * the conforming rate, as the walk does. Before, they charged the refused
 * requests too. So a store that admits less than its capacity looked full, and
 * its pooled callers waited in a queue that did not exist. MODEL.md §1.8.
 *
 * Nothing in this file moved. The rows `rate-limit` and `rate-limit-retried` of
 * MODEL.md §9 did not move. The output of `one-edit-sweep.ts` and
 * `one-edit-fleets.mts` was the same byte for byte. The bench trees, the corpus
 * starters, the golden `maximal.design.yaml` and three Black Friday designs did
 * not move at eight traffic factors.
 *
 * Designs with pooled callers in front of a limited node moved, where the node
 * had more offered load than capacity. Three grids of such designs hold 2,685
 * solves. Of these, 864 moved, and no status changed.
 *
 * Against the event simulation, the p50 of a caller went from +847% to −6%, and
 * from +923% to −7%. One figure got worse: the answered rate of a caller went
 * from +6.8% to −15.6%. The board reads the two calls of the other caller as
 * parallel calls. The event simulation makes them in sequence, so it calls the
 * node less. The product owner signed off on 2026-12-14.
 *
 * ── A tie of two totals keeps the round's own rates (signed off 2026-12-13) ──
 *
 * A node that the ceiling pass has not reached serves the lower of two rates:
 * what the round offers it, and what its callers let through. The two are
 * compared by their totals. Where the node sheds at its capacity, both totals
 * are its capacity, and the request classes can mix differently. A rounding
 * bit then chose the mix. Now a total must be lower by more than `SAME_RATE`
 * to replace the round's rates.
 *
 * What moved: `tests/fixtures/complex/feed.design.yaml` at 15.7× and 15.85×.
 * Timeline cache sheds there, and the mix that the rounding chose sent less
 * scroll traffic to Posts. The shared wait at Posts then found room, and
 * Publish API lost the ceiling that its search found. The p50 went from
 * 706.0 ms to 796.8 ms at 15.7× and from 705.5 ms to 796.6 ms at 15.85×, the
 * level of the factors on each side. Both still settle.
 *
 * ── The object store reads 11,000 requests a second per prefix (signed off 2026-12-16) ──
 *
 * The read rate of `object-store` went from 5,500 to 11,000 requests a second
 * for each replica, in its default and in its baseline. A replica of this
 * component is one prefix. The S3 user guide, read on 2026-12-16, gives at
 * least 11,000 GET/HEAD requests a second for each partitioned prefix. 5,500
 * was its earlier figure. The component states one rate, so the write figure
 * of 3,500 is not in the model.
 *
 * Nothing in this file moved, because no case here uses `object-store`. No
 * scenario starter, golden, bench tree or test fixture uses it. Thus the
 * same-figures snapshot and the one-edit sweep did not move. A before and
 * after solve took 42 designs at 12 traffic factors, from 0.25× to 24×. They
 * are the starters, the bench trees and each design file in the repository.
 *
 * One design moved: `docs/evidence/testbeds/product-audit/filler.design.yaml`,
 * which is a record. Its `media` node has two prefixes. Its utilisation is half
 * of what it was: 13.7% to 6.8% at 1×, and 26.4% to 13.2% from 2×. From
 * 10×, 230 to 265 figures on other nodes move by 0.0057% at most. The solve
 * settles in 5 rounds where it took 8. No status changed.
 *
 * The product owner signed off on 2026-12-16.
 *
 * ── A timeout far above a retried wait leaves the wait as it was (signed off 2026-12-21) ──
 *
 * The search that inverts a retried wait stopped at a tolerance of its bracket
 * over 2²⁰. With a timeout, the bracket is the attempts times the timeout. So a
 * timeout of 10⁹ ms made the tolerance about a second, and a wait near 10 ms
 * read 0. Now the tolerance is also at most the upper end of the current
 * bracket over 2²⁰. MODEL.md §8 item 48.
 *
 * What moved: a call with the `fail` fallback and a timeout far above its wait.
 * A front end of 1 ms in front of a vector store, at 78 rps, read a system p50
 * and p99 of 1.0 ms at timeouts of 10⁸ and 10⁹ ms. It now reads 10.998 ms and
 * 60.997 ms, the figures with no timeout. The event simulation gives a p50 near
 * 11.0 ms and a p99 near 61.1 ms at each timeout, identical seed for seed.
 *
 * Nothing in this file moved. These did not move: 23,660 solves of the
 * starters, the one-edit designs, the bench trees and the designs with a cycle,
 * from a calm start and from a storm; `one-edit-sweep.ts` (23,520 solves);
 * `signoff.ts`; `one-edit-fleets.mts`; `starter-levels.ts`; the ten board
 * testbeds; and probes of derived-rate components and of wait cycles with a
 * timeout.
 *
 * The product owner's words: "Sign off, land it." Signed off on 2026-12-21.
 *
 * ── A storm starts where every retried call spends all its attempts (signed off 2026-12-21) ──
 *
 * A solve from a storm started each node at 20 times its calm load. Attempts
 * multiply along a path, so three retried edges with 3 attempts each give 27,
 * and a storm started below the load that keeps it alive. It now starts at the
 * load where each retried call spends each attempt that its budget allows. A
 * design with a wait cycle keeps the start at 20 times. MODEL.md §8 item 42.
 *
 * Only solves from a storm move. What the change repairs: a → b → c → d, with 3
 * attempts and a timeout of 100 ms on each edge, and `d` at 23,000 rps. After a
 * stall of 2 s, the event simulation answers 0 at `a`, in 5 of 5 seeds.
 *
 *   entry rps   d offered: simulation   before           after
 *       900                 24,255      939, healthy     24,300, saturated
 *     1,000                 26,961      1,044, healthy   27,000, saturated
 *     1,100                 29,603      1,148, healthy   29,700, saturated
 *
 * What else moved: the 13-node retried bench tree from a storm, at 4, 8 and 16
 * times its traffic. Each of these solves ends `oscillating`, before and after.
 * No status moved.
 *
 *   n0 served          5,869.8 → 5,575.2 rps    n1 errors    6.55% → 7.02%
 *   n0 p50             1,090.2 → 1,311.6 ms     n3 served    5,747.0 → 5,765.7 rps
 *   n0 errors at 4×    94.62% → 97.28%          n4 offered   11,980.6 → 11,988.0 rps
 *   n0 errors at 8×    97.31% → 98.64%          n4 errors    4.89% → 4.95%
 *   n0 errors at 16×   98.65% → 99.32%
 *   n1 offered         12,190.2 → 12,246.8 rps
 *   n1 served          11,400.0 → 11,395.6 rps
 *   n1 p50             208.1 → 219.5 ms
 *
 * Neither n0 figure is right. The event simulation answers 11,779 rps at n0
 * where its calls run in parallel, and 7,609 rps in sequence. That defect was
 * there before, and it is MODEL.md §8 item 65.
 *
 * The wider checks, before against after:
 * - 23,660 solves (the starters, the one-edit designs, the bench trees and the
 *   designs with a cycle): 76 differ, all from a storm. 41 of them change only
 *   their rounds. 83 do not settle, before and after, and no status moved.
 * - Past the 13-node tree, the 251-node tree at 16× moves by up to 3.2 × 10⁻⁶ on
 *   a figure of a node, and by 2.2 × 10⁻⁵ on one term, the errors that n0
 *   inherits. `checkout.fan-out` at 8, 16 and 24× moves by up to 1.1 × 10⁻⁵ on a
 *   figure (the errors of `ledger`), and by 1.1 × 10⁻⁴ on one term, a queueing
 *   time of 0.0009 ms. The other moves are 1.4 × 10⁻⁷ or less, or at the limit
 *   of a double.
 * - 854 solves of derived-rate components, of wait cycles with a timeout and of
 *   retried pools: 39 figures move by up to 3.7 × 10⁻⁵, all from a storm. 122 do
 *   not settle, before and after.
 * - `one-edit-sweep.ts`: 0 of 23,520 differ, and 75 do not settle on each side.
 *   `one-edit-fleets.mts`: 0 of 20,448 differ. `signoff.ts`, `starter-levels.ts`
 *   and the ten board testbeds: the same.
 *
 * Nothing in this file moved. The product owner signed off on 2026-12-21.
 *
 * ── A pool reads the measured spread of its work (signed off 2026-12-21) ──
 *
 * The limit of a thread pool, and the wait for a thread below it, took the work
 * as exponential. Now a pool whose service times are measured reads their
 * spread. The limit is the larger of the exponential one and one from Kingman's
 * wait. Two repairs come with it. Past its shed threshold a node keeps the
 * exponential wait where that pool keeps up, and a full queue empties at the
 * limit of the pool. MODEL.md §8 item 35.
 *
 * With it, the check for a pool with room reads the same hold as the search, so
 * the served rate no longer falls at some steps as the traffic increases.
 * MODEL.md §8 item 44.
 *
 * What moved: a pool with measured service times. 12 threads at a rate of 800
 * rps, with 10 ms of own work and a call of 5 ms, against 5 seeds of 900 s:
 *
 *   p99 ÷ p50   rps     figure   simulation   before    after
 *   1.2         680     p99      37.8         74.4      41.1 ms
 *   1.2         740     p99      89.4         710.9     96.0 ms
 *   1.2         1,040   served   772.0        742.7     760.0 rps
 *   1.2         1,040   p99      683.3        708.5     674.5 ms
 *   1.5         680     p99      46.6         80.7      62.7 ms
 *   1.5         740     p99      238.7        717.6     375.3 ms
 *   1.5         1,040   served   748.9        737.6     751.8 rps
 *   1.5         1,040   p99      710.6        717.6     704.2 ms
 *
 * In 24 pools and loads that the rule was not fitted on, each figure that moved
 * is closer. One figure moved away: the p50 of n1 in the 13-node bench tree at
 * 10,000 rps and a ratio of 1.5, 24.7 → 24.6 ms against 25.4 ms. The product
 * owner accepted it, and the limit at a ratio of 1.2, which is 1.1% high.
 *
 * What moved with no measured pair: a pool with a p99 equal to its p50. That
 * pool served 760 or 744 rps above its limit, and now serves 744 at each level.
 *
 * The wider checks, with no pair measured: 23,660 solves, `one-edit-sweep.ts`
 * (23,520 solves), `one-edit-fleets.mts` (20,448), `signoff.ts`,
 * `starter-levels.ts` and the ten board testbeds do not move, and the same
 * solves do not settle. 854 solves of derived-rate components and of wait cycles
 * with a timeout do not move. With each pair measured, 900 solves of the
 * starters and the bench trees change no status, and the largest move is 0.7%,
 * the p99 of n1 in the plain bench tree at twice its traffic.
 *
 * The product owner signed off on 2026-12-21.
 *
 * ── The order of the nodes in the file changes no figure (signed off 2026-12-25) ──
 *
 * Where two callers want one thread of a full pool, the solve gives it to the
 * first. So the order of `design.nodes` decided which of them was served. The
 * solve now reads the nodes and the edges in the order of their ids. MODEL.md §8
 * item 43.
 *
 * What moved: 143 of 24,000 solves of 4,000 random designs, at 0.5 to 16 times
 * the traffic. 453 of the 24,000 depended on the order before, and none does now.
 * Two callers of a pool of 8 threads, at 400 rps, served 36 and 183 rps in one
 * order and 183 and 36 rps in the other. They serve 36 and 183 rps in both. The
 * repair does not make the split even, which it is in truth.
 *
 * Of the 143, 4 settled before and do not now, and 5 settle now and did not before.
 * In each of them the order by id is another path of the rounds.
 *
 * Nothing in this file moved. In 23,660 solves of the starters, the one-edit
 * designs and the bench trees, some figures moved in their last bits only. The
 * most is 1.1 × 10⁻¹³ relative, on an error rate of 0.1%, which is 10⁻¹⁶. The
 * nodes, the edges and the names in a finding keep the order of the file.
 *
 * The product owner signed off on 2026-12-25.
 *
 * ── A cycle whose calls multiply shows the wait of one lap (signed off 2026-12-25) ──
 *
 * A cycle with no timeout has no end to its wait. The solve said so only where the
 * load settled. Where the calls of the cycle multiply, the load does not settle
 * either, and the wait of 64 rounds went on the board: Infinity, NaN or millions
 * of years. Such a cycle now gives the wait of one lap, and the finding
 * "Synchronous cycle with no timeout". MODEL.md §8 item 49.
 *
 * What moved: 108 of 24,000 solves of 4,000 random designs, at 0.5 to 16 times
 * the traffic. None of them settles, before or after. 10 had a figure that was not
 * finite, and none has now. In one of them the p99 of the system was Infinity, and
 * it is 843 ms.
 *
 * Nothing in this file moved, and none of 23,660 solves of the starters, the
 * one-edit designs and the bench trees.
 *
 * The product owner signed off on 2026-12-25.
 *
 * ── A solve that does not settle names the store whose copies are full (signed off 2026-12-25) ──
 *
 * The finding names the node that is the furthest above its rate. The search for
 * it left out the write charge, the work of a write on each copy of a store. So a
 * store that its writes filled was passed over, and the finding named a node that
 * stood still. MODEL.md §8 item 61.
 *
 * What moved: the node that the finding names, in 22 of 24,000 solves of 4,000
 * random designs, at 0.5 to 16 times the traffic. No figure moved, in those, in
 * this file, or in 23,660 solves of the starters, the one-edit designs and the
 * bench trees.
 *
 * The product owner signed off on 2026-12-25.
 *
 * ── A timeout of 0 or less is no timeout (signed off 2026-12-25) ──
 *
 * The solver read such a timeout as a caller that waits forever in the error rate,
 * and as a wait of 0 or less in the latency. So a full service looked healthy to
 * its caller. Both now read one function, `getTimeoutMs`, and so do the rules, so
 * `retry.without-timeout` fires on a timeout of 0. MODEL.md §8 item 45.
 *
 * What moved: 863 of 24,000 solves of 4,000 random designs, at 0.5 to 16 times
 * the traffic, each with such a timeout. 260 had a wait below 0. One design settled
 * before at each of its six levels of traffic, and it does not settle now. Each design with
 * a timeout of 0 now gives the figures of the same design with none, to the bit.
 * An app server that calls one with 2 replicas, with a timeout of 0:
 *   traffic   caller p50, before / now   status, before / now
 *   100 rps       12 / 24 ms             healthy / healthy
 *   1,500 rps     12 / 38 ms             healthy / healthy
 *   1,700 rps     12 / 1,596 ms          healthy / queueing
 *
 * Nothing in this file moved, and none of 23,660 solves of the starters, the
 * one-edit designs and the bench trees. No shipped design has such a timeout.
 *
 * The product owner signed off on 2026-12-25, the rule and the field with it.
 *
 * ── A scaled fleet reads its status from the replicas that run (signed off 2026-12-25) ──
 *
 * A fleet with a scaler, declared at 0 replicas, read `down` while its scaler ran
 * replicas and it answered. The status read the replicas of the design. It now
 * reads the ones that run, as the utilisation does. MODEL.md §8 item 41, its
 * second half.
 *
 * What moved: one word, the status of such a fleet, in 960 of 24,000 solves of
 * 4,000 random designs, at 0.5 to 16 times the traffic. An app server declared at
 * 0 with a scaler up to 8 runs 4 replicas at 2,000 rps, and reads `healthy` where
 * it read `down`. At 9,000 rps it reads `saturated`.
 *
 * No figure moved, in those, in this file, or in 23,660 solves of the starters, the
 * one-edit designs and the bench trees. No shipped design declares 0 replicas.
 *
 * The product owner signed off on 2026-12-25.
 *
 * ── A thread pool counts a call by the share of the requests that make it (signed off 2026-12-27) ──
 *
 * The mean hold of a thread came from one pair of quantiles for each request. So a
 * call that fewer than half of the requests make held no thread at the p50, and one
 * that more than half make held a thread in each request. The mean is now over the
 * sets of calls that a request can make, each with its probability. MODEL.md §1.7,
 * and §8 item 21.
 *
 * What moved: each design where a service with a thread pool makes a call for a
 * share of its requests. A caller with 64 threads and a target of 1 s, at 1,500 rps:
 *   share that calls   served, before / now   limit of the threads
 *   2%                 844 / 1,500 rps        1,500 rps
 *   10%                844 / 562              553
 *   50%                844 / 125              123
 *   51%                 63 / 122              120
 *   100%                63 / 63                62
 * Of 96 solves of the starters and the 27 design files of the repository, at 1, 2
 * and 4 times the traffic, 4 moved. `product-audit/filler.design.yaml` moved at each
 * level: a latency of 3 nodes by 1 ms, and no status. `complex/feed.design.yaml`
 * moved at 4 times: the feed service gets a limit from its threads, the failed share
 * of the system goes from 8.9% to 13.1%, and its p50 from 126 ms to 23 ms.
 *
 * A second event simulation, which is not in the repository, judged 8,040 designs
 * that no repair saw. The wrong verdicts of 3,000 random trees fell from 86 to 68.
 * One tree is new where the board holds and that simulation breaks. Of 1,680 pairs
 * of one caller and one target, 10 are new where the board breaks and it holds.
 *
 * Nothing in this file moved, and none of 23,520 solves of the one-edit designs.
 * No starter and no bench tree moved. A design with no call for a share runs the
 * code of before: 0 of 20,053 such designs moved.
 *
 * The product owner signed off on 2026-12-27.
 *
 * ── The search for a retry storm counts at most 100,000 servers (signed off 2026-12-27) ──
 *
 * It takes one step for each server at work, and the count is the rate of a replica times its
 * service time. One mistyped service time held the solve for minutes. The latency has had the same
 * limit since `finite-queue.ts`, which says why it can only overstate a wait. No figure in this file
 * moves: no node here has as many servers.
 *
 * ── The search for a retried wait finds a narrow step (signed off 2026-12-27) ──
 *
 * The Newton search ended at a small step, and on a narrow component of the mixture a step can be
 * small where the level is still far. So the wait of a retried call could stop before that
 * component, most of all where the times of the target are almost constant. The search now ends
 * only where the level is within 10⁻³ too. MODEL.md §8 item 59.
 *
 * What moved: 662 settled solves of 24,000 of 4,000 random designs, at 0.5 to 16 times the traffic.
 * Against a solve with an exact search, 622 came closer, 28 stayed as far, and 12 went further away
 * by at most 0.04 percentage points. 386 were more than 1% off, and 83 are now. No solve stopped
 * settling, and the six of one design started to. 13 status words changed, and no issue did. The
 * error went both ways, also the way that is not safe.
 *
 * Nothing in this file moved, and none of 23,520 solves of the starters and the one-edit designs.
 */

const REGISTRY = buildComponentRegistry();
const components = { components: REGISTRY };

const edge = (id: string, from: string, to: string, fanout = 1): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout,
});

const chain = (replicas = { api: 6, db: 1 }): Design => ({
  title: "Chain",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: replicas.api },
    { id: "db", componentId: "nosql-store", replicas: replicas.db },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 3)],
});

const at = (trafficFactor: number, design: Design = chain()): SolveInput => ({
  design,
  workload: buildDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

interface NodePin {
  offeredRps: number;
  throughputRps: number;
  utilisation: number;
  latencyMs: number;
  queueDepth: number;
  loadStatus: NodeState["loadStatus"];
}

const assertNode = (actual: NodeState | undefined, expected: NodePin): void => {
  if (!actual) throw new Error("expected node to be in the result");
  expect(actual.offeredRps).toBeCloseTo(expected.offeredRps, 6);
  expect(actual.throughputRps).toBeCloseTo(expected.throughputRps, 6);
  expect(actual.utilisation).toBeCloseTo(expected.utilisation, 6);
  expect(actual.latencyP99Ms).toBeCloseTo(expected.latencyMs, 6);
  expect(actual.backlog).toBeCloseTo(expected.queueDepth, 6);
  expect(actual.loadStatus).toBe(expected.loadStatus);
};

const assertEdgeBaseRps = (
  edges: ReturnType<typeof solve>["edges"],
  id: string,
  baseRps: number,
): void => {
  expect(edges[id]?.baseRps).toBeCloseTo(baseRps, 6);
};

describe("solver parity — the chain", () => {
  it("0.5×", () => {
    const result = solve(at(0.5), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 1000,
      throughputRps: 1000,
      utilisation: 0,
      latencyMs: 69.22434288309799,
      queueDepth: 20.964042096192916,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 1000,
      throughputRps: 1000,
      utilisation: 0.05555555555555555,
      latencyMs: 69.22434288309799,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 3000,
      throughputRps: 3000,
      utilisation: 0.25,
      latencyMs: 18.000000000006644,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 1000);
    assertEdgeBaseRps(result.edges, "api-db", 3000);
  });

  it("1×", () => {
    const result = solve(at(1), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0,
      latencyMs: 69.22435380337065,
      queueDepth: 41.92809037916811,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0.1111111111111111,
      latencyMs: 69.22435380337065,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 6000,
      throughputRps: 6000,
      utilisation: 0.5,
      latencyMs: 18.000008114361236,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-db", 6000);
  });

  it("1.5×", () => {
    const result = solve(at(1.5), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 3000,
      throughputRps: 3000,
      utilisation: 0,
      latencyMs: 69.29996780243825,
      queueDepth: 62.956393214427436,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 3000,
      throughputRps: 3000,
      utilisation: 0.16666666666666666,
      latencyMs: 69.29996780243825,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 9000,
      throughputRps: 9000,
      utilisation: 0.75,
      latencyMs: 18.056193414816466,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 3000);
    assertEdgeBaseRps(result.edges, "api-db", 9000);
  });

  it("4×", () => {
    const result = solve(at(4), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 8000,
      throughputRps: 8000,
      utilisation: 0,
      latencyMs: 168.315247538253,
      queueDepth: 990.6128183488471,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 8000,
      throughputRps: 8000,
      utilisation: 0.4444444444444444,
      latencyMs: 168.315247538253,
      queueDepth: 222.6128183488471,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 24000,
      throughputRps: 10800,
      utilisation: 2,
      latencyMs: 120.63081073312094,
      queueDepth: 886.6726339762733,
      loadStatus: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 8000);
    assertEdgeBaseRps(result.edges, "api-db", 24000);
  });

  it("8×", () => {
    const result = solve(at(8), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 16000,
      throughputRps: 16000,
      utilisation: 0,
      latencyMs: 171.76224205782557,
      queueDepth: 1997.7081128945606,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 16000,
      throughputRps: 16000,
      utilisation: 0.8888888888888888,
      latencyMs: 171.76224205782557,
      queueDepth: 1229.7081128945606,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 48000,
      throughputRps: 10800,
      utilisation: 4,
      latencyMs: 120.63081073312094,
      queueDepth: 886.6726339762733,
      loadStatus: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 16000);
    assertEdgeBaseRps(result.edges, "api-db", 48000);
  });
});

describe("solver parity — a cache in front of the store", () => {
  const cache: ComponentDefinition = {
    schema: "kzkt/component@1",
    id: "cache.test",
    title: "Cache",
    archetype: "cache",
    category: "storage",
    summary: "A cache, for testing that only misses reach the origin.",
    ports: { in: [{ key: "reads", label: "Reads" }], out: [{ key: "misses", label: "Misses" }] },
    params: [],
    baseline: {
      replicaCapacityRps: 100000,
      hitRate: 0.9,
      confidence: {
        replicaCapacityRps: { tier: "estimate" },
        hitRate: { tier: "estimate" },
      },
    },
  };

  it("1×", () => {
    const withCache: Design = {
      ...chain(),
      nodes: [...chain().nodes, { id: "cache", componentId: "cache.test", replicas: 1 }],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-cache", "api", "cache", 3),
        edge("cache-db", "cache", "db"),
      ],
    };

    const result = solve(
      { ...at(1), design: withCache },
      { components: new Map([...REGISTRY, [cache.id, cache]]) },
    );

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0,
      latencyMs: 67.28101149884273,
      queueDepth: 31.583705997583408,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0.1111111111111111,
      latencyMs: 67.28101149884273,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 599.9999999999999,
      throughputRps: 599.9999999999999,
      utilisation: 0.04999999999999999,
      latencyMs: 18,
      queueDepth: 0,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.cache, {
      offeredRps: 6000,
      throughputRps: 6000,
      utilisation: 0.06,
      latencyMs: 18,
      queueDepth: 23.4519020227756,
      loadStatus: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-cache", 6000);
    // Literal changed with step 2, per this file's own docstring: `edgeStates`
    // (and `contributorsTo`) omitted the forwarded fraction before this step,
    // so an edge leaving a cache with `hitRate: 0.9` reported ten times the
    // load that actually flowed. `db.offeredRps` was already fixed at
    // `599.9999999999999` above — this is that same number, now agreeing
    // with the edge that carries it, which is the bug getting fixed.
    assertEdgeBaseRps(result.edges, "cache-db", 599.9999999999999);
  });
});

/**
 * ── The one case latency-in-the-fixed-point moved, and it moved on purpose ──
 *
 * ── Not a number move. Every figure below is the one it always was ──
 *
 * `api` and `db` call each other synchronously and no edge on the loop declares
 * a timeout, so the caller waits for a callee waiting for the caller: there is
 * no fixed point for the wait to reach. Latency joining the iteration is what
 * lets the solver SAY that — `outcome` is no longer `settled` and
 * `solve.sync-cycle-latency-unbounded` replaces a warning that called the
 * numbers "a floor".
 *
 * **The numbers stay the floor, deliberately.** Reporting the iteration's last
 * pass instead was tried and reverted: it is `MAX_ITERATIONS` multiplied by one
 * trip round the loop, so it doubled to 52,644 when the cap doubled and read as
 * a measurement of nothing. One trip is at least a quantity — a lower bound —
 * and `propagate` drops the seeds for the final walk when the cycle did not
 * settle, which is what produces it. Load and latency are decoupled in exactly
 * this case, so nothing is inconsistent: a cycle diverges only when no edge on
 * it has a timeout, and with no timeout latency cannot reach load at all.
 *
 * Where the iteration DOES change a number is a cycle that converges, and there
 * it corrects an under-report rather than inflating one — see
 * `tests/simulation/solve.test.ts`, "walks the whole loop once the wait is bounded", where
 * a three-hop ring goes from 280.6ms to 509.5ms.
 */
describe("solver parity — the capped cycle", () => {
  it("converges on its load, and reports its wait as unbounded", () => {
    const loop: Design = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", 2),
        edge("db-api", "db", "api", 2),
      ],
    };

    const result = solve(at(1, loop), components);

    expect(isConverged(result)).toBe(false);
    expect(result.findings.map((each) => each.ruleId)).toContain(
      "solve.sync-cycle-latency-unbounded",
    );
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0,
      latencyMs: 543.7007623650696,
      queueDepth: 943.3601284426626,
      loadStatus: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 23600,
      throughputRps: 17100,
      utilisation: 1.3111111111111111,
      latencyMs: 543.7007623650696,
      queueDepth: 3072,
      loadStatus: "saturated",
    });
    assertNode(result.nodes.db, {
      offeredRps: 34200,
      throughputRps: 10800,
      utilisation: 2.85,
      latencyMs: 429.48632793980556,
      queueDepth: 1024,
      loadStatus: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-db", 34200);
    assertEdgeBaseRps(result.edges, "db-api", 21600);
  });
});

/**
 * `event-stream`, fixed because nothing fixed it and a wrong number lived
 * there for five phases.
 *
 * `event-stream.yaml` authored `keySkew` as a 1–20 ratio — "how much busier
 * the hottest partition is than an even split" — against a solver that defines
 * it as a FRACTION beyond an even split and clamps to `[0, 1]`. Its capacity
 * block stated `keySkew: 1` to match, so the param and the capacity agreed
 * with each other and were wrong together: no check comparing the two would
 * have found it. `hottestShardShare` resolved to 1.0, putting the whole log on
 * one of twelve partitions.
 *
 * Corrected to a fraction, `min: 0, max: 0.9, default: 0`, matching the two
 * datastores that already had it right. Measured either side of the change
 * rather than argued:
 *
 *   1×   utilisation 0.6  -> 0.05,  served 2,000 either way
 *   8×   utilisation 4.8  -> 0.4,   served 3,300 -> 16,000, saturated -> healthy
 *
 * At 8× the component was shedding 12,700 of 16,000 rps because of an
 * authoring unit. Signed off as a deliberate solver number move; the class of
 * bug is closed by `SOLVER_FIELD_DOMAIN`, which now fails the registry build
 * for a param whose range leaves its field's domain.
 */
const stream = (): Design => ({
  title: "Stream",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "log", componentId: "event-stream", replicas: 1 },
  ],
  edges: [edge("client-log", "client", "log")],
});

describe("solver parity — an event stream at its declared throughput", () => {
  it("1×", () => {
    const result = solve(at(1, stream()), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.log, {
      offeredRps: 2000,
      throughputRps: 2000,
      utilisation: 0.05,
      latencyMs: 18,
      queueDepth: 0,
      loadStatus: "healthy",
    });
  });

  it("8× — well inside capacity, where it used to be saturated", () => {
    const result = solve(at(8, stream()), components);

    expect(isConverged(result)).toBe(true);
    assertNode(result.nodes.log, {
      offeredRps: 16000,
      throughputRps: 16000,
      utilisation: 0.4,
      latencyMs: 18,
      queueDepth: 0,
      loadStatus: "healthy",
    });
  });
});

describe("solver parity — a retried tree past the ceiling of its root", () => {
  it.each([
    { nodeCount: 51, rootRps: 8429.19, firstChildRps: 9003.27 },
    { nodeCount: 251, rootRps: 5883.21, firstChildRps: 7235.02 },
  ])(
    "holds the root of $nodeCount nodes at its ceiling and each rung at one answer",
    ({ nodeCount, rootRps, firstChildRps }) => {
      [2, 4, 8].forEach((trafficFactor) => {
        const result = solve(
          {
            design: retriedTree(nodeCount),
            workload: benchWorkload,
            registryVersion: "test",
            trafficFactor,
          },
          components,
        );

        expect(isConverged(result)).toBe(true);
        expect(result.nodes.n0?.throughputRps).toBeCloseTo(rootRps, 1);
        expect(result.nodes.n1?.throughputRps).toBeCloseTo(firstChildRps, 1);
        expect(result.nodes.n1?.errorRate).toBeCloseTo(0.0005, 5);
        expect(result.nodes.n1?.status).toBe("healthy");
      });
    },
    30_000,
  );
});
