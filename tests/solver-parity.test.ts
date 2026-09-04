import { loadComponentRegistry } from "kzkt/registry/loader";
import { isSettled } from "kzkt/simulation/output";
import { solve } from "kzkt/simulation/solver";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState, SolveInput } from "kzkt/simulation/output";

/**
 * Pins today's solver output before Milestone 2 step 2 restructures the
 * iteration. `docs/MILESTONE-2.md` step 1b: the only mechanical enforcement
 * the identity constraint (a design with no `retry`/`timeoutMs` produces
 * identical numbers) can have, and the only way to find out whether the
 * relative convergence predicate lands safely rather than merely argued.
 *
 * Every literal below is captured output, not hand-computed — that is the
 * point of a parity test. When a later step changes one on purpose, update it
 * here with the reason recorded in `docs/MILESTONE-2.md`, not silently.
 *
 * ── Changes that deliberately moved nothing ─────────────────
 *
 * A write is charged to every replica rather than spread across them, on
 * unsharded datastores only — `writeCostMultiplier`. Every figure below is
 * unchanged for three independent reasons, any one of which would have been
 * enough: this corpus holds no unsharded datastore, `createDefaultWorkload`
 * declares a single READ segment so there are no writes to charge, and every
 * case runs its store at one replica, where a write has nowhere else to be.
 *
 * `withSolverDefaults` derives `rpsPerReplica` from `concurrency / hold` when a
 * component states a ceiling in slots and no rate. Every figure below is
 * unchanged, and that is the point: each shipped component states its own rate,
 * and a stated rate always wins, so the derivation is unreachable from this
 * corpus. It exists for components whose capacity is connections rather than
 * requests — see `tests/node.test.ts`, "a ceiling stated in slots".
 *
 * ── Deliberate moves since the pin ───────────────────────────
 *
 * **Three cost weights are a published price rather than a judgement
 * (2026-09-03), and nothing here moved.** `storage.sql` went 3.0 to 1.85 and
 * `cache.redis` 0.8 to 1.65, each the vendor's own on-demand hourly rate over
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
 * `docs/scoping/scope-competitor-replication.md` §9
 *
 * **The corpus retune (2026-09-03): `storage.sql` declares a write at twice a
 * read, and `checkout.fan-out`'s mix flips to 35% orders. Nothing here moved**
 * — no case in this file uses `storage.sql`, and none declares a write
 * segment. In the registry corpus the two together move 700 figures, every one
 * of them `checkout.fan-out`: it rests at 117ms rather than 89, is quiet at 4×
 * with the ledger at 89.9% against a 90% threshold, and comes apart from 4.5×
 * — 6× goes from 492ms and 19% errors to 910ms and 17%, 8× from 495ms and 71%
 * to 917ms and 68%. The p99 near 900ms is the ledger's queue of commits
 * draining at a write's pace. The write time alone, on the old mix, failed
 * the 4× rung (the ledger at 162% by 2.5×); the mix restores the authored
 * shape, and it was the number that was wrong.
 * `docs/scoping/scope-corpus-retune.md`
 *
 * **A node's headline latency is over the segments that reach it
 * (2026-09-03), and nothing here moved.** The walk answers every (node,
 * segment) pair and the card took the maximum over all of them, so a segment
 * `carries` keeps off a node could own its figure. Harmless while every
 * segment saw one service time at a node; with `storage.sql` declaring a
 * write time, `feed.read-path`'s `authors` — reads only, by `carries` —
 * reported the write's 64ms. Eighteen figures in the registry corpus, all that
 * node, and no grade. Every case here declares one segment, which reaches
 * everything it is walked at. `docs/scoping/scope-simulation-audit.md` §5
 * item 20
 *
 * **A full queue drains at the pace of the writes in it (2026-09-03), and
 * nothing here moved.** The drain read `queueDepth ÷ rpsPerReplica` as if
 * every queued request were a read; it is stretched now by how much longer
 * the average request in ONE machine's queue takes — the write DURATION,
 * weighted by the copies that hold it, and deliberately not the replication
 * multiplier, which says how full a fleet is and nothing about one machine's
 * wall clock. Charging the copies too was measured first: 46 figures, all
 * `checkout.fan-out`, its headline p50 at 8× from 397 to 767ms on a store
 * that had declared no write time. The landed form is 1 for every such store,
 * so the registry corpus was byte-identical until `storage.sql` declared one
 * above. Every case here declares a single READ segment, where the ratio is 1
 * by construction. `design/fix.ts` replays the same drain now: it had kept the
 * fleet-sized queue over the reachable rate that the walk gave up the same
 * day, and a charge with no duration axis.
 * `docs/scoping/scope-simulation-audit.md` N5, §5 item 19
 *
 * **A bounded queue drains at one replica's rate, not the fleet's reachable
 * rate (2026-09-03), and nothing here moved.** `queueDepth × replicas ÷
 * effectiveRps` cancelled to `queueDepth ÷ rpsPerReplica` everywhere the two
 * rates agree, which is everywhere unskewed — and this corpus holds no sharded
 * store with a skewed key, the same reason `writeCostMultiplier` and the hot
 * shard's ceiling left it untouched. In the registry corpus it moves 32
 * figures, all of them `feed.read-path` at 8× and 12×: `posts` from 169.5ms to
 * 103.3ms, the headline p50 from 168.5 to 102.3 and the p99 from 228.5 to
 * 219.0. That scenario's p99 objective is 200ms, so it fails at 8× before and
 * after and no grade moves with it.
 * `docs/scoping/scope-simulation-audit.md` N5, §5 item 7
 *
 * **The headline `p95` is fitted per segment rather than across them
 * (2026-09-03), and nothing here moved.** `system.p50` and `system.p99` each
 * take their own maximum, so on a design where different segments own them a
 * single log-normal fitted to that pair described neither population. Every
 * case below declares one segment through `createDefaultWorkload`, where the
 * two owners cannot differ and the fit is the same fit. In the registry corpus
 * it moves `system.p95` on eleven of 6,762 settled figures and nothing else —
 * `feed.read-path` by up to 16%, `checkout.fan-out` by up to 1% — and no
 * scenario grades on `p95`, so no SLO crossing moves with it.
 * `docs/scoping/scope-simulation-audit.md` P4, §5 item 13
 *
 * **`serviceTimeVariability` reads `toSigma` rather than a hardcoded `2.326`
 * (2026-09-03), and nothing here moved.** The two spellings of `Z99` differ by
 * 1.5 × 10⁻⁴, which moves `Cs²` by 0.03% to 0.12% depending on how wide the
 * tail is. It reaches no figure in this corpus, and no figure in the registry
 * corpus either — all 6,762 settled numbers across the four scenarios at seven
 * traffic factors are byte-identical, because not one shipped `serviceTimeMs`
 * is measured or `benchmarked`, so every `Cs²` is floored at exponential
 * before the z-score can matter. The single figure that moved anywhere is
 * `tests/solve.test.ts`'s shedder fixture, the one place a fat tail is
 * declared: 127.255196816606 to 127.2472105654592.
 * `docs/scoping/scope-simulation-audit.md` §5 item 18
 *
 * **The retried wait's bisection went from 32 to 20 halvings (2026-09-03), and
 * nothing here moved at the resolution it is pinned at.** The search resolves a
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
 * `docs/scoping/scope-solver-performance.md`
 *
 * **A hot shard's ceiling became the machine it lives on (2026-08-31), and
 * nothing here moved.** `toCapacity` took one shard's ceiling as
 * `evenKeyRps / shardCount` — the fleet's throughput split evenly among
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
 * ruled out on the way are in `docs/scoping/scope-sharding.md`.
 *
 * **Nothing here moved for the retried-wait convolution (2026-08-31), and that
 * is the fixture rather than the change.** `edgeWaitMs` stopped multiplying a
 * mean attempt count by a quantile and now inverts the mixture of per-attempt
 * sums — but every design below either declares no retry or drives no failure,
 * and `isRetried` returns false for both, which routes them down the exact
 * expression they always took. Where the corpus DOES retry, it moved:
 * `checkout.fan-out` at 8x went 481.6 to 470.1ms and at 16x 508.5 to 512.5,
 * with `errorRate` identical at every rung — the wait changed, not the
 * failure. `docs/scoping/scope-solver-opportunities.md` has the measurements.
 *
 * `queueDepth`, six values, at the math audit. Two corrections landed on the
 * same line and nothing else in this file moved:
 *
 *  - Little's Law now takes the SERVED rate. A request shed at admission is
 *    refused rather than held, so counting offered had the store at 8× holding
 *    48,000 when it was serving 12,000.
 *  - The depth is capped by the queue the component declares. `DeclaredCapacity`
 *    has said "bounded queue, overflow → rejection" since Phase 0 and nothing
 *    read it, so a store declaring 1,024 reported 57,344 waiting.
 *
 * That `latencyMs`, `utilisation` and every `status` were untouched by those two
 * is the useful part: they reach occupancy and nothing else.
 *
 * `servedRps`, at the same audit. `shedAbove` is described by `DeclaredCapacity` as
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
 * largest move this file has ever taken.** `queueingFactor` was `1/(1−ρ)` —
 * the M/M/1 wait, which is the wait for a queue with ONE server. Every
 * component in the registry holds 15 to 200 requests at once by its own
 * arithmetic (`rpsPerReplica × p50`, Little's Law at capacity), and at that
 * width a queue barely forms until it is nearly full. Simulated per component,
 * the old factor's p99 error ran **+96% to +1920%**; the replacement's runs
 * **−2% to +40%**. `docs/scoping/scope-queueing-discipline.md` has the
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
 * unsharded datastore, `createDefaultWorkload` declares a single READ segment
 * so there are no writes to charge, and every case runs its store at one
 * replica, where a write has nowhere else to be. Where the corpus DOES write,
 * it moves — `checkout.fan-out`'s `ledger` sheds from 6x rather than serving
 * every request at 122% utilisation, and the scenario's cliff moves from
 * between 6x and 8x to between 4x and 6x. `tests/solve.test.ts` has the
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
 * queue for it. `docs/scoping/scope-simulation-audit.md` §2.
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
 * `docs/scoping/scope-simulation-audit.md` N6.
 *
 * ── A deliberate move that moves nothing here, recorded anyway ──
 *
 * A cache no longer absorbs a WRITE segment: `forwardedFraction` returns 1
 * for one, so every write reaches the store behind it. `cache.yaml` has
 * claimed exactly that since it was written — "Does NOT help writes" — while
 * the model absorbed every segment at the read hit rate.
 *
 * Nothing in this file moves, and that is the property worth pinning rather
 * than a symptom of the change being inert: `TrafficSegment.kind` is optional
 * and absent means read, so every workload authored before it — including
 * this file's `createDefaultWorkload` — is unaffected to the last digit. The
 * move is real and is exercised in `tests/solve.test.ts`, where a half-write
 * workload puts 1,150 rps on a store that a segment-blind cache left at 300.
 *
 * Occupancy is the second of the same shape. Little's Law now sums over
 * segments — `L = Σ λ_c W_c` — where it paired the TOTAL served rate with the
 * WORST segment's wait, so a slow segment carrying a tenth of the traffic
 * charged its wait to all of it. A one-term sum is exactly the old product,
 * so every `queueDepth` and every `status` here is unchanged;
 * `tests/solve.test.ts` holds a store's load fixed and varies only the mix,
 * where the two forms differ by 2× and the scalar one returned the all-slow
 * number exactly.
 *
 * ── Phase 5, steps 3 and 4: fallbacks and breakers, and what moved here (nothing) ──
 *
 * `fallback` attenuates a residual and `circuitBreaker.openFraction` discounts
 * load and wait and adds a residual of its own — both are opt-in per edge, and
 * no fixture in this file declares either. `NodePin` doesn't carry cost either,
 * so the registry's `costUnits` rollout (step 0) has nothing here to move —
 * cost is a reading over the settled design, never a term the fixed point
 * feeds back into. All three are exercised where they belong instead:
 * `tests/solve.test.ts`'s "retries and timeouts" and "circuit breakers" suites
 * assert the numbers move in the direction each name claims, and its "cost"
 * suite covers `system.costUnits`. This is the re-pin `docs/MILESTONE-5.md`
 * calls for at the close of step 5 — recorded once both moves had landed,
 * naming both, per the convention above: a design with no `fallback` and no
 * `openFraction` produces the numbers it always has, to the last digit.
 */

const REGISTRY = loadComponentRegistry();
const components = { components: REGISTRY };

const edge = (id: string, from: string, to: string, fanout = 1): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout,
});

const chain = (replicas = { api: 6, db: 1 }): Design => ({
  schema: "sdc/design@1",
  title: "Chain",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: replicas.api },
    { id: "db", component: "storage.nosql", replicas: replicas.db },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 3)],
});

const at = (trafficFactor: number, design: Design = chain()): SolveInput => ({
  design,
  workload: createDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

interface NodePin {
  offeredRps: number;
  servedRps: number;
  utilisation: number;
  latencyMs: number;
  queueDepth: number;
  status: NodeState["status"];
}

const assertNode = (actual: NodeState | undefined, expected: NodePin): void => {
  if (!actual) throw new Error("expected node to be in the result");
  expect(actual.offeredRps).toBeCloseTo(expected.offeredRps, 6);
  expect(actual.servedRps).toBeCloseTo(expected.servedRps, 6);
  expect(actual.utilisation).toBeCloseTo(expected.utilisation, 6);
  expect(actual.latencyMs).toBeCloseTo(expected.latencyMs, 6);
  expect(actual.queueDepth).toBeCloseTo(expected.queueDepth, 6);
  expect(actual.status).toBe(expected.status);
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

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 1000,
      servedRps: 1000,
      utilisation: 0,
      latencyMs: 69.22434288309799,
      queueDepth: 20.964042096192916,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 1000,
      servedRps: 1000,
      utilisation: 0.05555555555555555,
      latencyMs: 69.22434288309799,
      queueDepth: 0,
      status: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 3000,
      servedRps: 3000,
      utilisation: 0.25,
      latencyMs: 18.000000000006644,
      queueDepth: 0,
      status: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 1000);
    assertEdgeBaseRps(result.edges, "api-db", 3000);
  });

  it("1×", () => {
    const result = solve(at(1), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0,
      latencyMs: 69.2245134839856,
      queueDepth: 41.92818084478457,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0.1111111111111111,
      latencyMs: 69.2245134839856,
      queueDepth: 0,
      status: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 6000,
      servedRps: 6000,
      utilisation: 0.5,
      latencyMs: 18.000126765714672,
      queueDepth: 0,
      status: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-db", 6000);
  });

  it("1.5×", () => {
    const result = solve(at(1.5), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 3000,
      servedRps: 3000,
      utilisation: 0,
      latencyMs: 69.40602101214608,
      queueDepth: 63.046518447428085,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 3000,
      servedRps: 3000,
      utilisation: 0.16666666666666666,
      latencyMs: 69.40602101214608,
      queueDepth: 0,
      status: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 9000,
      servedRps: 9000,
      utilisation: 0.75,
      latencyMs: 18.134996698932525,
      queueDepth: 0,
      status: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 3000);
    assertEdgeBaseRps(result.edges, "api-db", 9000);
  });

  it("4×", () => {
    const result = solve(at(4), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 8000,
      servedRps: 8000,
      utilisation: 0,
      latencyMs: 151.05492216772825,
      queueDepth: 852.972847169397,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 8000,
      servedRps: 8000,
      utilisation: 0.4444444444444444,
      latencyMs: 151.05492216772825,
      queueDepth: 84.97284716939703,
      status: "queueing",
    });
    assertNode(result.nodes.db, {
      offeredRps: 24000,
      servedRps: 10800,
      utilisation: 2,
      latencyMs: 103.33333333333333,
      queueDepth: 700.1706511255645,
      status: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 8000);
    assertEdgeBaseRps(result.edges, "api-db", 24000);
  });

  it("8×", () => {
    const result = solve(at(8), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 16000,
      servedRps: 16000,
      utilisation: 0,
      latencyMs: 155.42967292443737,
      queueDepth: 1726.9009602639305,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 16000,
      servedRps: 16000,
      utilisation: 0.8888888888888888,
      latencyMs: 155.42967292443737,
      queueDepth: 958.9009602639305,
      status: "queueing",
    });
    assertNode(result.nodes.db, {
      offeredRps: 48000,
      servedRps: 10800,
      utilisation: 4,
      latencyMs: 103.33333333333333,
      queueDepth: 700.1706511255645,
      status: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 16000);
    assertEdgeBaseRps(result.edges, "api-db", 48000);
  });
});

describe("solver parity — a cache in front of the store", () => {
  const cache: ComponentDefinition = {
    schema: "sdc/component@1",
    id: "cache.test",
    name: "Cache",
    archetype: "cache",
    category: "Storage",
    summary: "A cache, for testing that only misses reach the origin.",
    ports: { in: [{ key: "reads", label: "Reads" }], out: [{ key: "misses", label: "Misses" }] },
    params: [],
    capacity: {
      rpsPerReplica: 100000,
      hitRate: 0.9,
      confidence: {
        rpsPerReplica: { tier: "estimate" },
        hitRate: { tier: "estimate" },
      },
    },
  };

  it("1×", () => {
    const withCache: Design = {
      ...chain(),
      nodes: [...chain().nodes, { id: "cache", component: "cache.test", replicas: 1 }],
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

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0,
      latencyMs: 67.28101149884273,
      queueDepth: 31.583705997583408,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0.1111111111111111,
      latencyMs: 67.28101149884273,
      queueDepth: 0,
      status: "healthy",
    });
    assertNode(result.nodes.db, {
      offeredRps: 599.9999999999999,
      servedRps: 599.9999999999999,
      utilisation: 0.04999999999999999,
      latencyMs: 18,
      queueDepth: 0,
      status: "healthy",
    });
    assertNode(result.nodes.cache, {
      offeredRps: 6000,
      servedRps: 6000,
      utilisation: 0.06,
      latencyMs: 18,
      queueDepth: 23.4519020227756,
      status: "healthy",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-cache", 6000);
    // Literal changed with step 2, per this file's own docstring: `edgeStates`
    // (and `contributorsTo`) omitted the forwarded fraction before this step,
    // so an edge leaving a cache with `hitRate: 0.9` reported ten times the
    // load that actually flowed. `db.offeredRps` was already pinned at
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
 * `tests/solve.test.ts`, "walks the whole loop once the wait is bounded", where
 * a three-hop ring goes from 280.6ms to 509.5ms.
 */
describe("solver parity — the capped cycle", () => {
  it("settles its load, and reports its wait as unbounded", () => {
    const loop: Design = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", 2),
        edge("db-api", "db", "api", 2),
      ],
    };

    const result = solve(at(1, loop), components);

    expect(isSettled(result)).toBe(false);
    expect(result.findings.map((each) => each.ruleId)).toContain(
      "solve.sync-cycle-latency-unbounded",
    );
    assertNode(result.nodes.client, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0,
      latencyMs: 543.7007623650696,
      queueDepth: 943.3601284426626,
      status: "healthy",
    });
    assertNode(result.nodes.api, {
      offeredRps: 23600,
      servedRps: 17100,
      utilisation: 1.3111111111111111,
      latencyMs: 543.7007623650696,
      queueDepth: 3072,
      status: "saturated",
    });
    assertNode(result.nodes.db, {
      offeredRps: 34200,
      servedRps: 10800,
      utilisation: 2.85,
      latencyMs: 429.48632793980556,
      queueDepth: 1024,
      status: "saturated",
    });
    assertEdgeBaseRps(result.edges, "client-api", 2000);
    assertEdgeBaseRps(result.edges, "api-db", 34200);
    assertEdgeBaseRps(result.edges, "db-api", 21600);
  });
});

/**
 * `stream.log`, pinned because nothing pinned it and a wrong number lived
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
  schema: "sdc/design@1",
  title: "Stream",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "log", component: "stream.log", replicas: 1 },
  ],
  edges: [edge("client-log", "client", "log")],
});

describe("solver parity — an event stream at its declared throughput", () => {
  it("1×", () => {
    const result = solve(at(1, stream()), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.log, {
      offeredRps: 2000,
      servedRps: 2000,
      utilisation: 0.05,
      latencyMs: 18,
      queueDepth: 0,
      status: "healthy",
    });
  });

  it("8× — well inside capacity, where it used to be saturated", () => {
    const result = solve(at(8, stream()), components);

    expect(isSettled(result)).toBe(true);
    assertNode(result.nodes.log, {
      offeredRps: 16000,
      servedRps: 16000,
      utilisation: 0.4,
      latencyMs: 18,
      queueDepth: 0,
      status: "healthy",
    });
  });
});
