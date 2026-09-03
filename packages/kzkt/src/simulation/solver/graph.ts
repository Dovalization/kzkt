import { addSegmentRate, ratesAt, type SegmentRates, totalRate, totalRateAt } from "./by-segment";
import { capacityAt, servedRates } from "./design-index";
import {
  attemptMultiplier,
  edgeAttempts,
  edgeContribution,
  edgeFailureRate,
  edgeRetryBudget,
} from "./edge";
import { type CycleSeed, resolveRoundFacts, type RoundFacts } from "./walk";

import type { DesignIndex } from "./design-index";
import type { Divergence, ErrorBreakdown, LatencySplit, SolveStatus } from "kzkt/simulation/output";

/**
 * Across rounds: the fixed point load settles to, and the walk that reads it.
 *
 * One round is `walk.ts` and the resolved graph is `design-index.ts`; this is
 * the iteration over them — `advanceRound` is `F(offered)`, `settle` applies it
 * until nothing moves, and `propagate` walks the answer one last time. What one
 * edge does to a single call lives in `edge.ts`, what one node is lives in
 * `node.ts`, and `solve.ts` takes the `Flow` this produces and shapes it into
 * `SolveResult`.
 *
 * **Two fixed points, not one, since latency joined the iteration.** Load is
 * the outer question and always was. A synchronous cycle makes the WAIT
 * self-referential too — a caller waits for a callee waiting for the caller —
 * so `walk.ts` reads last round's downstream terms on re-entry and this file
 * asks, separately, whether those stopped moving. `latencyHasSettled` is that
 * question, and it is asked only where a cycle exists, because everywhere else
 * latency is a pure function of load and the load test already answers it.
 */

/**
 * One fixed-point step, `F(offered)`. Everything downstream of `offered` —
 * served, latency, failure and timeout rates, attempt multipliers — is
 * derived fresh within the round rather than carried from the last one, so
 * the fixed point stays well-defined over `offered` alone.
 *
 * The seam retries actually circulate through: each edge's contribution is
 * multiplied by `attemptMultiplier`, sourced from the TARGET's derived
 * failure rate this round. `attempts: 1` (the default when no `retry` is
 * set — invariant 3/6, never resolved from a registry default) makes the
 * multiplier exactly `1` for any failure rate, so a design with no retries
 * anywhere reproduces today's plain fan-out × share forwarding bit for bit.
 *
 * Shedding and retrying are two separate, stacked multipliers, not one
 * combined factor. Shedding happens once, at the SOURCE, baked into `served`
 * before an edge is even considered — admission control: "I refuse to try."
 * Retrying happens AT THE EDGE, on top of that already-shed value —
 * "I tried, it didn't land, I try again." Because a shedding node's own
 * failure rate feeds every caller's edge failure rate and therefore that
 * caller's own multiplier, a saturated node's rejections cause MORE retried
 * load to land back on it next round — the loop that makes cascading
 * failure and retry storms emergent rather than scripted.
 *
 * No branch on `edge.mode` here. Async edges get exactly the same
 * `attemptMultiplier` treatment as sync ones — a producer retrying a failed
 * publish is real load — sourced from `resolveRoundFacts`, which computes a
 * result for every node regardless of how (or whether) it's walk-reachable.
 * What keeps an UNAWAITED async edge out of the caller's latency and failure
 * rate is `DesignIndex.waitEligibleEdges` excluding it from the walk's own
 * recursion, not a check here. `awaited: true` puts it back in that set —
 * see `Edge.awaited` — and this function needs no change to honour that,
 * because it was never looking at `mode` to begin with.
 */
export function advanceRound(
  offered: ReadonlyMap<string, SegmentRates>,
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  segmentIds: readonly string[],
  previousSeeds?: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>>,
): { offered: Map<string, SegmentRates>; facts: RoundFacts } {
  const served = servedRates(offered, designIndex);
  const facts = resolveRoundFacts(designIndex, offered, served, segmentIds, previousSeeds);
  const { latencyByNodeSegment, latencyP50ByNodeSegment, failureByNodeSegment } = facts;

  const next = new Map<string, SegmentRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  designIndex.edges.forEach((edge) => {
    const sourceServed = served.get(edge.from.node);
    const target = next.get(edge.to.node);
    if (!sourceServed || !target) return;

    const sourceEntry = designIndex.nodes.get(edge.from.node);

    sourceServed.forEach((rate, segmentId) => {
      const base = edgeContribution(
        edge,
        segmentId,
        rate,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeSegmentIds.has(segmentId),
      );
      if (base === 0) return;

      const target99 = latencyByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const target50 = latencyP50ByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const targetFailure = failureByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const failure = edgeFailureRate(
        edge,
        segmentId,
        { p50Ms: target50, p99Ms: target99 },
        targetFailure,
      );
      const multiplier = attemptMultiplier(
        failure,
        edgeAttempts(edge, segmentId),
        edgeRetryBudget(edge, segmentId),
      );

      addSegmentRate(target, segmentId, base * multiplier);
    });
  });

  return { offered: next, facts };
}

/**
 * Load propagates until it stops changing, rather than in one topological
 * sweep.
 *
 * A sweep needs a DAG, and nothing stops someone drawing a cycle — a retry
 * loop, a service calling back into its caller. Iterating handles both: an
 * acyclic graph settles in as many rounds as it is deep, and a cyclic one
 * either settles or does not. Not settling is not an error. It is reported as
 * a finding rather than thrown.
 *
 * Graph depth plus a geometric tail near criticality — the docs estimate
 * ~50, and 64 costs nothing against a loop that always settled well inside
 * the old cap of 24.
 */
const MAX_ITERATIONS = 64;

/**
 * Relative and per-segment rather than absolute and segment-blind, over the
 * union of both rounds' segment keys. `0.0001` is chosen so its crossover
 * against the old flat `0.5` sits at exactly 5,000 rps — tighter below that,
 * looser above it, which is the tradeoff `tests/solver-parity.test.ts` exists
 * to check. The floor exists only so the check stays finite near zero
 * traffic; at this magnitude it never binds inside the fixture range.
 *
 * Tested against the UNDAMPED next round — the residual `F(x) − x` — never
 * the damped step. A damped step is the residual times α, so testing it
 * quietly loosens ε by 1/α exactly when damping is active: at the 0.125
 * floor, a solve could declare itself settled while still 8ε from the fixed
 * point. Measured on the residual, ε means the same thing damped or not,
 * and with α = 1 the two tests are bit-identical.
 */
const RELATIVE_CONVERGENCE_EPSILON = 0.0001;
const CONVERGENCE_FLOOR_RPS = 0.001;

/** The same job `CONVERGENCE_FLOOR_RPS` does, in the unit latency is measured in. */
const CONVERGENCE_FLOOR_MS = 0.001;

const hasConverged = (
  offered: ReadonlyMap<string, SegmentRates>,
  undampedDelta: ReadonlyMap<string, SegmentRates>,
  nodeIds: readonly string[],
): boolean =>
  nodeIds.every((nodeId) => {
    const before = ratesAt(offered, nodeId);

    return [...ratesAt(undampedDelta, nodeId)].every(
      ([segmentId, delta]) =>
        Math.abs(delta) / Math.max(before.get(segmentId) ?? 0, CONVERGENCE_FLOOR_RPS) <
        RELATIVE_CONVERGENCE_EPSILON,
    );
  });

/**
 * Whether a cycle's latency has stopped moving, on the same terms as its load.
 *
 * **Only asked when a cycle exists, and that is what preserves the identity.**
 * Latency is a pure function of load everywhere else — walk the graph, read the
 * answer — so on an acyclic design "did load settle" already answers "did
 * latency settle", and adding a second test would change the iteration count on
 * every design that ships. A re-entry is the one place latency depends on its
 * own previous value, which is the only place a second fixed point exists to
 * ask about.
 *
 * The same relative epsilon `hasConverged` uses, against the same floor, so a
 * cycle is held to the load iteration's standard rather than a looser one
 * invented here.
 */
const latencyHasSettled = (
  previous: RoundFacts | undefined,
  current: RoundFacts,
  cycleNodeIds: readonly string[],
): boolean => {
  if (cycleNodeIds.length === 0) return true;
  if (!previous) return false;

  return cycleNodeIds.every((nodeId) => {
    const before = ratesAt(previous.latencyByNodeSegment, nodeId);
    const after = ratesAt(current.latencyByNodeSegment, nodeId);
    const segmentIds = new Set([...before.keys(), ...after.keys()]);

    return [...segmentIds].every((segmentId) => {
      const beforeValue = before.get(segmentId) ?? 0;
      const afterValue = after.get(segmentId) ?? 0;
      return (
        Math.abs(afterValue - beforeValue) / Math.max(beforeValue, CONVERGENCE_FLOOR_MS) <
        RELATIVE_CONVERGENCE_EPSILON
      );
    });
  });
};

/**
 * Damping state, threaded through the recursion so detection history and the
 * current factor ride along without growing `settle`'s parameter list.
 *
 * `alpha` starts at 1 (no damping) and only ever ratchets down. Every
 * feedback signal in this model is a function of node totals and every stage
 * is non-decreasing, so started from the minimum state a design that never
 * oscillates reaches a non-decreasing, convergent sequence on its own —
 * damping exists for the non-monotonicity this model was built with:
 * per-segment `fanout`/`share`/`carries` combined with proportional
 * shedding, where one segment's growth can push another's served share down
 * enough that a downstream total falls while an upstream one rises.
 *
 * It is no longer the only one. Autoscaling (`capacityAt`) makes
 * `effectiveRps` a `ceil` step in offered load, so shedding and the walk's ρ
 * are sawtooth in it — negative feedback with a discontinuity, which does not
 * guarantee a fixed point exists. Fifteen hundred solves across two
 * adversarial shapes all settled within eleven iterations, so it is a
 * suspected gap rather than a reproduced one
 * (`docs/scoping/scope-simulation-audit.md` P3).
 */
interface SettleState {
  readonly alpha: number;
  readonly previousDelta: ReadonlyMap<string, SegmentRates> | undefined;
  /**
   * The last round's walked answer, which the next round's cycle re-entries
   * read and which its latency-convergence test compares against.
   *
   * `undefined` on the first round, which is what makes that round — and every
   * round of every acyclic design, where no re-entry ever happens — identical
   * to the pre-iteration behaviour.
   */
  readonly previousFacts: RoundFacts | undefined;
  /**
   * Whether the LOAD test passed on the round just finished.
   *
   * Read only at the cap, and it is what tells the two ways of running out
   * apart. Load still moving is `growing`/`oscillating`/`unfinished` and
   * `divergenceAt` names the node; load settled while latency kept climbing is
   * a different fact with a different repair, and reporting it as "still
   * settling" would understate a cycle that never ends.
   */
  readonly loadSettledLastRound: boolean;
}

const INITIAL_SETTLE_STATE: SettleState = {
  alpha: 1,
  previousDelta: undefined,
  previousFacts: undefined,
  loadSettledLastRound: false,
};

/**
 * A sign flip in any node's, for any segment's, round-over-round delta.
 *
 * Per segment rather than on node totals, because the model's one
 * oscillation source IS per-segment — share/`carries`/fan-out against
 * proportional shedding — and that mechanism can flip two segments in
 * antiphase while their node's total holds perfectly flat. Watching totals
 * would let exactly the oscillation damping exists for walk past the
 * detector, and the cap would then misreport it as `unfinished` rather than
 * `oscillating`.
 */
export const isOscillating = (
  previous: ReadonlyMap<string, SegmentRates> | undefined,
  current: ReadonlyMap<string, SegmentRates>,
): boolean =>
  previous !== undefined &&
  [...current].some(([nodeId, deltas]) =>
    [...deltas].some(([segmentId, delta]) => {
      const previousValue = previous.get(nodeId)?.get(segmentId) ?? 0;
      return previousValue !== 0 && delta !== 0 && Math.sign(delta) !== Math.sign(previousValue);
    }),
  );

/**
 * `0.5` is the right first value for a reason worth stating: the damped
 * eigenvalue is `1 + α(λ−1)`, a clean period-2 alternation is `λ = −1`, and
 * `α = 0.5` maps that to exactly 0. Halves again on persistent oscillation,
 * floored at `0.125` so damping can never fully stall the iteration.
 */
const nextAlpha = (current: number, oscillating: boolean): number =>
  oscillating ? Math.max(0.125, current === 1 ? 0.5 : current / 2) : current;

/**
 * `after − before` per segment, over the union of both maps' keys — every
 * segment `before` names first, in its order, then any `after` introduced.
 * Key order is load-bearing: `classifyStalledOutcome` and `divergenceAt` sum
 * these, and a floating-point sum depends on the order of its terms.
 */
const segmentDeltas = (before: SegmentRates, after: SegmentRates): SegmentRates => {
  const deltas: SegmentRates = new Map();

  before.forEach((beforeValue, segmentId) => {
    deltas.set(segmentId, (after.get(segmentId) ?? 0) - beforeValue);
  });
  after.forEach((afterValue, segmentId) => {
    if (!deltas.has(segmentId)) deltas.set(segmentId, afterValue);
  });

  return deltas;
};

const toUndampedDelta = (
  offered: ReadonlyMap<string, SegmentRates>,
  undamped: ReadonlyMap<string, SegmentRates>,
  nodeIds: readonly string[],
): Map<string, SegmentRates> =>
  new Map(
    nodeIds.map(
      (nodeId) =>
        [nodeId, segmentDeltas(ratesAt(offered, nodeId), ratesAt(undamped, nodeId))] as const,
    ),
  );

/**
 * `offered + α(F(offered) − offered)`, elementwise over every node and segment.
 *
 * The `α === 1` fast path in `settle` below — using `undamped` directly rather
 * than routing it through this arithmetic — is load-bearing, not a style
 * choice: `before + 1×(after−before)` is not always bit-identical to `after`
 * in floating point, so without that branch a design that never oscillates
 * could still drift in its last digit from the damping algebra alone,
 * breaking parity silently.
 */
const applyDamping = (
  offered: ReadonlyMap<string, SegmentRates>,
  undamped: ReadonlyMap<string, SegmentRates>,
  alpha: number,
  nodeIds: readonly string[],
  segmentIds: readonly string[],
): Map<string, SegmentRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const before = offered.get(nodeId) ?? new Map<string, number>();
      const after = undamped.get(nodeId) ?? new Map<string, number>();
      const damped: SegmentRates = new Map(
        segmentIds.map((segmentId) => {
          const beforeValue = before.get(segmentId) ?? 0;
          const afterValue = after.get(segmentId) ?? 0;
          return [segmentId, beforeValue + alpha * (afterValue - beforeValue)];
        }),
      );
      return [nodeId, damped] as const;
    }),
  );

/**
 * How much the total offered load is still moving, round over round, as a
 * fraction of the total itself — the signal that tells a stalled iteration
 * apart from a merely slow one.
 */
const GROWTH_THRESHOLD_RATIO = 0.01;

/**
 * Which of the three ways an iteration can fail to settle within budget.
 *
 * `alpha < 1` first: damping only ever engages on a detected sign flip, so if
 * it is still active at the cap the iteration was oscillating, whether or not
 * it also happens to be trending in one direction. Otherwise, compare the
 * final round's movement against the current total — still growing by more
 * than `GROWTH_THRESHOLD_RATIO` is `growing`; anything smaller is `unfinished`,
 * a design that is basically flat but has not yet crossed the (deliberately
 * strict) relative-epsilon threshold.
 */
export const classifyStalledOutcome = (
  alpha: number,
  offered: ReadonlyMap<string, SegmentRates>,
  previousDelta: ReadonlyMap<string, SegmentRates> | undefined,
  nodeIds: readonly string[],
): Exclude<SolveStatus, "settled"> => {
  if (alpha < 1) return "oscillating";

  const totalOffered = nodeIds.reduce((sum, nodeId) => sum + totalRateAt(offered, nodeId), 0);
  // Net per node — the growth question is about load still arriving, and a
  // per-segment rebalance that cancels within a node is not growth.
  const totalDelta = previousDelta
    ? [...previousDelta.values()].reduce((sum, deltas) => sum + Math.abs(totalRate(deltas)), 0)
    : 0;

  return totalOffered > 0 && totalDelta / totalOffered > GROWTH_THRESHOLD_RATIO
    ? "growing"
    : "unfinished";
};

/**
 * The highest-scoring node, or nothing when none scores above zero.
 *
 * Absence is `undefined` rather than a `{ nodeId: "" }` sentinel: an empty id
 * reads as a node, and the "did anything win" test then hides inside a falsy
 * string check that a real id could in principle fail.
 */
const highestScoring = (
  nodeIds: readonly string[],
  score: (nodeId: string) => number,
): { nodeId: string; score: number } | undefined =>
  nodeIds.reduce<{ nodeId: string; score: number } | undefined>((best, nodeId) => {
    const value = score(nodeId);
    if (value <= 0) return best;
    return best && best.score >= value ? best : { nodeId, score: value };
  }, undefined);

/**
 * The worst node to name when the iteration did not settle.
 *
 * Furthest past its own ceiling, when any node has one. That measure reads `0`
 * for every capacity-less node, so a cycle where NOTHING declares a ceiling —
 * the design that most often reaches this function — scores zero everywhere and
 * picks nobody; the finding used to ship naming no node at all. The fallback
 * closes that with the only signal such a design has: the node carrying the most
 * load, and how fast that load is still moving.
 *
 * The two answers are different quantities, so `Divergence` is a union and each
 * arm names its own. See the note there.
 */
export const divergenceAt = (
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, SegmentRates>,
  previousDelta: ReadonlyMap<string, SegmentRates> | undefined,
): Divergence | undefined => {
  const nodeIds = [...designIndex.nodes.keys()];

  const mostOverCapacity = highestScoring(nodeIds, (nodeId) => {
    const entry = designIndex.nodes.get(nodeId);
    if (!entry) return 0;

    // At the load it is actually carrying, so a node whose policy grew it is
    // not reported as the one that diverged when it was the only one keeping up.
    const offeredHere = totalRateAt(offered, nodeId);
    const capacity = capacityAt(entry, offeredHere);
    if (capacity.effectiveRps <= 0) return 0;

    // AT or past its ceiling, not merely on the way there. `highestScoring`
    // accepts any positive score, so a 70-node acyclic chain reported its first
    // node as over-capacity at 17% — the arm claimed the word on the strength
    // of the node being busiest rather than being full.
    // `docs/scoping/scope-simulation-audit.md` P2.
    const utilisation = offeredHere / capacity.effectiveRps;
    return utilisation >= 1 ? utilisation : 0;
  });

  if (mostOverCapacity) {
    return {
      kind: "over-capacity",
      nodeId: mostOverCapacity.nodeId,
      utilisation: mostOverCapacity.score,
    };
  }

  const busiest = highestScoring(nodeIds, (nodeId) => totalRateAt(offered, nodeId));
  if (!busiest) return undefined;

  // `busiest.score` is its offered total, positive by construction — so this
  // needs no divide-by-zero guard.
  const movedThisRound = previousDelta ? Math.abs(totalRateAt(previousDelta, busiest.nodeId)) : 0;

  return {
    kind: "growth-per-round",
    nodeId: busiest.nodeId,
    growthPerRound: movedThisRound / busiest.score,
  };
};

/**
 * Where the iteration stopped, and why. All `settle` can answer on its own:
 * everything derived FROM the fixed point — served rates, latency, failure —
 * is walked once afterwards, by `propagate`.
 */
export interface Settled {
  offered: Map<string, SegmentRates>;
  iterations: number;
  outcome: SolveStatus;
  /** Which node to blame, and in what sense. Absent when it settled. */
  divergence?: Divergence;
  /**
   * Nodes on a synchronous cycle whose LATENCY was still moving at the cap.
   *
   * Empty when the iteration settled, and empty on every acyclic design. It is
   * a second fixed point rather than a second opinion about the first:
   * `outcome` is about load, and a cycle's latency can climb for ever while its
   * load sits perfectly still — which is what happens when nothing on the loop
   * declares a timeout, since a caller waits for a callee that is waiting for
   * it.
   */
  unsettledCycleNodeIds: readonly string[];
}

/** The fixed point, plus everything derived from it in one post-settle walk. */
export interface Flow extends Settled {
  served: Map<string, SegmentRates>;
  latencyByNodeSegment: Map<string, Map<string, number>>;
  latencySplitByNodeSegment: Map<string, Map<string, LatencySplit>>;
  latencyP50ByNodeSegment: Map<string, Map<string, number>>;
  failureByNodeSegment: Map<string, Map<string, number>>;
  failureBreakdownByNodeSegment: Map<string, Map<string, ErrorBreakdown>>;
  /** Every node the walk found on a synchronous cycle, settled or not. */
  cycleNodeIds: readonly string[];
}

/**
 * What `settle` hands `propagate`: where the iteration stopped, and the seeds
 * it stopped on.
 *
 * The seeds ride along because the post-settle walk has to read them. Walking
 * the settled load with no seeds would answer every re-entry with zero again —
 * throwing away the whole iteration in its last step, and reporting the floor
 * this change exists to remove.
 */
interface SettleResult {
  settled: Settled;
  seeds: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
}

const settle = (
  designIndex: DesignIndex,
  entries: Map<string, SegmentRates>,
  segmentIds: readonly string[],
  offered: Map<string, SegmentRates>,
  iteration: number,
  state: SettleState,
): SettleResult => {
  const nodeIds = [...designIndex.nodes.keys()];

  if (iteration >= MAX_ITERATIONS) {
    const outcome = classifyStalledOutcome(state.alpha, offered, state.previousDelta, nodeIds);
    const divergence = divergenceAt(designIndex, offered, state.previousDelta);

    return {
      settled: {
        offered,
        iterations: iteration,
        outcome,
        // Only when the LOAD half was already settled. Otherwise `outcome` and
        // `divergenceAt` are already reporting why this ran out, and naming the
        // cycle again would put two findings on one fact.
        unsettledCycleNodeIds: state.loadSettledLastRound
          ? (state.previousFacts?.cycleNodeIds ?? [])
          : [],
        ...(divergence ? { divergence } : {}),
      },
      seeds: state.previousFacts?.cycleSeeds,
    };
  }

  const { offered: undamped, facts } = advanceRound(
    offered,
    designIndex,
    entries,
    segmentIds,
    state.previousFacts?.cycleSeeds,
  );
  const undampedDelta = toUndampedDelta(offered, undamped, nodeIds);
  const wasOscillating = isOscillating(state.previousDelta, undampedDelta);
  const alpha = nextAlpha(state.alpha, wasOscillating);
  const next = alpha === 1 ? undamped : applyDamping(offered, undamped, alpha, nodeIds, segmentIds);

  // Converged means the RESIDUAL is small — offered against F(offered), not
  // against the damped step. See the note on the epsilon above.
  //
  // And, on a design with a synchronous cycle, that latency has stopped moving
  // too. Load can settle while latency is still climbing — a cycle with no
  // retries feeds nothing back into load at all — so stopping on the load test
  // alone would report a cycle's first or second pass as its answer.
  const hasSettledLoad = hasConverged(offered, undampedDelta, nodeIds);
  const hasSettled =
    hasSettledLoad && latencyHasSettled(state.previousFacts, facts, facts.cycleNodeIds);

  return hasSettled
    ? {
        settled: {
          offered: next,
          iterations: iteration + 1,
          outcome: "settled",
          unsettledCycleNodeIds: [],
        },
        seeds: facts.cycleSeeds,
      }
    : settle(designIndex, entries, segmentIds, next, iteration + 1, {
        alpha,
        previousDelta: undampedDelta,
        previousFacts: facts,
        loadSettledLastRound: hasSettledLoad,
      });
};

export function propagate(
  designIndex: DesignIndex,
  entries: Map<string, SegmentRates>,
  segmentIds: readonly string[],
): Flow {
  const start = new Map<string, SegmentRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  const { settled: result, seeds } = settle(
    designIndex,
    entries,
    segmentIds,
    start,
    0,
    INITIAL_SETTLE_STATE,
  );
  const served = servedRates(result.offered, designIndex);
  const {
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
    cycleNodeIds,
    // The settled seeds, so a re-entry in this last walk reads what the
    // iteration converged on rather than the zero it started from — UNLESS it
    // never converged, in which case the seeds are a multiple of the iteration
    // cap rather than an answer, and one trip round the loop is the honest
    // floor to report beside a finding that says the wait is unbounded.
  } = resolveRoundFacts(
    designIndex,
    result.offered,
    served,
    segmentIds,
    result.unsettledCycleNodeIds.length > 0 ? undefined : seeds,
  );

  return {
    ...result,
    served,
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
    cycleNodeIds,
  };
}
