import { type ClassRates, ratesAt, totalAt, totalFrom } from "./class-rates";
import { type DesignIndex, servedFrom } from "./design-index";
import { advanceRound, resolveRoundFacts } from "./resolve";

import type { Divergence, ErrorBreakdown, LatencySplit, SolveOutcome } from "@/simulation/output";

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
 * Relative and per-class rather than absolute and class-blind, over the
 * union of both rounds' class keys. `0.0001` is chosen so its crossover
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

const hasConverged = (
  before: ReadonlyMap<string, ClassRates>,
  after: ReadonlyMap<string, ClassRates>,
  nodeIds: readonly string[],
): boolean =>
  nodeIds.every((nodeId) => {
    const beforeRates = before.get(nodeId) ?? new Map<string, number>();
    const afterRates = after.get(nodeId) ?? new Map<string, number>();
    const classIds = new Set([...beforeRates.keys(), ...afterRates.keys()]);

    return [...classIds].every((classId) => {
      const beforeValue = beforeRates.get(classId) ?? 0;
      const afterValue = afterRates.get(classId) ?? 0;
      return (
        Math.abs(afterValue - beforeValue) / Math.max(beforeValue, CONVERGENCE_FLOOR_RPS) <
        RELATIVE_CONVERGENCE_EPSILON
      );
    });
  });

/**
 * Damping state, threaded through the recursion so detection history and the
 * current factor ride along without growing `settle`'s parameter list.
 *
 * `alpha` starts at 1 (no damping) and only ever ratchets down. Every
 * feedback signal in this model is a function of node totals and every stage
 * is non-decreasing, so started from the minimum state a design that never
 * oscillates reaches a non-decreasing, convergent sequence on its own —
 * damping exists only for the one non-monotonicity this model has: per-class
 * `fanout`/`share`/`carries` combined with proportional shedding, where one
 * class's growth can push another's served share down enough that a
 * downstream total falls while an upstream one rises.
 */
interface SettleState {
  readonly alpha: number;
  readonly previousDelta: ReadonlyMap<string, ClassRates> | undefined;
}

const INITIAL_SETTLE_STATE: SettleState = { alpha: 1, previousDelta: undefined };

/**
 * A sign flip in any node's, for any class's, round-over-round delta.
 *
 * Per class rather than on node totals, because the model's one oscillation
 * source IS per-class — share/`carries`/fan-out against proportional
 * shedding — and that mechanism can flip two classes in antiphase while
 * their node's total holds perfectly flat. Watching totals would let exactly
 * the oscillation damping exists for walk past the detector, and the cap
 * would then misreport it as `unfinished` rather than `oscillating`.
 */
export const isOscillating = (
  previous: ReadonlyMap<string, ClassRates> | undefined,
  current: ReadonlyMap<string, ClassRates>,
): boolean =>
  previous !== undefined &&
  [...current].some(([nodeId, deltas]) =>
    [...deltas].some(([classId, delta]) => {
      const previousValue = previous.get(nodeId)?.get(classId) ?? 0;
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

const undampedDeltaFrom = (
  offered: ReadonlyMap<string, ClassRates>,
  undamped: ReadonlyMap<string, ClassRates>,
  nodeIds: readonly string[],
): Map<string, ClassRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const before = ratesAt(offered, nodeId);
      const after = ratesAt(undamped, nodeId);
      const classIds = new Set([...before.keys(), ...after.keys()]);

      return [
        nodeId,
        new Map(
          [...classIds].map((classId) => [
            classId,
            (after.get(classId) ?? 0) - (before.get(classId) ?? 0),
          ]),
        ),
      ] as const;
    }),
  );

/**
 * `offered + α(F(offered) − offered)`, elementwise over every node and class.
 *
 * The `α === 1` fast path in `settle` below — using `undamped` directly rather
 * than routing it through this arithmetic — is load-bearing, not a style
 * choice: `before + 1×(after−before)` is not always bit-identical to `after`
 * in floating point, so without that branch a design that never oscillates
 * could still drift in its last digit from the damping algebra alone,
 * breaking parity silently.
 */
const applyDamping = (
  offered: ReadonlyMap<string, ClassRates>,
  undamped: ReadonlyMap<string, ClassRates>,
  alpha: number,
  nodeIds: readonly string[],
  classIds: readonly string[],
): Map<string, ClassRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const before = offered.get(nodeId) ?? new Map<string, number>();
      const after = undamped.get(nodeId) ?? new Map<string, number>();
      const damped: ClassRates = new Map(
        classIds.map((classId) => {
          const beforeValue = before.get(classId) ?? 0;
          const afterValue = after.get(classId) ?? 0;
          return [classId, beforeValue + alpha * (afterValue - beforeValue)];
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
  offered: ReadonlyMap<string, ClassRates>,
  previousDelta: ReadonlyMap<string, ClassRates> | undefined,
  nodeIds: readonly string[],
): Exclude<SolveOutcome, "settled"> => {
  if (alpha < 1) return "oscillating";

  const totalFromfered = nodeIds.reduce((sum, nodeId) => sum + totalAt(offered, nodeId), 0);
  // Net per node — the growth question is about load still arriving, and a
  // per-class rebalance that cancels within a node is not growth.
  const totalDelta = previousDelta
    ? [...previousDelta.values()].reduce((sum, deltas) => sum + Math.abs(totalFrom(deltas)), 0)
    : 0;

  return totalFromfered > 0 && totalDelta / totalFromfered > GROWTH_THRESHOLD_RATIO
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
  offered: ReadonlyMap<string, ClassRates>,
  previousDelta: ReadonlyMap<string, ClassRates> | undefined,
): Divergence | undefined => {
  const nodeIds = [...designIndex.nodes.keys()];

  const mostOverCapacity = highestScoring(nodeIds, (nodeId) => {
    const capacity = designIndex.nodes.get(nodeId)?.capacity;
    if (!capacity || capacity.effectiveRps <= 0) return 0;
    return totalAt(offered, nodeId) / capacity.effectiveRps;
  });

  if (mostOverCapacity) {
    return {
      kind: "over-capacity",
      nodeId: mostOverCapacity.nodeId,
      utilisation: mostOverCapacity.score,
    };
  }

  const busiest = highestScoring(nodeIds, (nodeId) => totalAt(offered, nodeId));
  if (!busiest) return undefined;

  // `busiest.score` is its offered total, positive by construction — so this
  // needs no divide-by-zero guard.
  const movedThisRound = previousDelta ? Math.abs(totalAt(previousDelta, busiest.nodeId)) : 0;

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
  offered: Map<string, ClassRates>;
  iterations: number;
  converged: boolean;
  outcome: SolveOutcome;
  /** Which node to blame, and in what sense. Absent when it settled. */
  divergence?: Divergence;
}

/** The fixed point, plus everything derived from it in one post-settle walk. */
export interface Flow extends Settled {
  served: Map<string, ClassRates>;
  latencyByNodeClass: Map<string, Map<string, number>>;
  latencySplitByNodeClass: Map<string, Map<string, LatencySplit>>;
  latencyP50ByNodeClass: Map<string, Map<string, number>>;
  failureByNodeClass: Map<string, Map<string, number>>;
  failureBreakdownByNodeClass: Map<string, Map<string, ErrorBreakdown>>;
  truncatedCycleNodeIds: readonly string[];
}

const settle = (
  designIndex: DesignIndex,
  entries: Map<string, ClassRates>,
  classIds: readonly string[],
  offered: Map<string, ClassRates>,
  iteration: number,
  state: SettleState,
): Settled => {
  const nodeIds = [...designIndex.nodes.keys()];

  if (iteration >= MAX_ITERATIONS) {
    const outcome = classifyStalledOutcome(state.alpha, offered, state.previousDelta, nodeIds);
    const divergence = divergenceAt(designIndex, offered, state.previousDelta);

    return {
      offered,
      iterations: iteration,
      converged: false,
      outcome,
      ...(divergence ? { divergence } : {}),
    };
  }

  const undamped = advanceRound(offered, designIndex, entries, classIds);
  const undampedDelta = undampedDeltaFrom(offered, undamped, nodeIds);
  const wasOscillating = isOscillating(state.previousDelta, undampedDelta);
  const alpha = nextAlpha(state.alpha, wasOscillating);
  const next = alpha === 1 ? undamped : applyDamping(offered, undamped, alpha, nodeIds, classIds);

  // Converged means the RESIDUAL is small — offered against F(offered), not
  // against the damped step. See the note on the epsilon above.
  return hasConverged(offered, undamped, nodeIds)
    ? { offered: next, iterations: iteration + 1, converged: true, outcome: "settled" }
    : settle(designIndex, entries, classIds, next, iteration + 1, {
        alpha,
        previousDelta: undampedDelta,
      });
};

export function propagate(
  designIndex: DesignIndex,
  entries: Map<string, ClassRates>,
  classIds: readonly string[],
): Flow {
  const start = new Map<string, ClassRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  const result = settle(designIndex, entries, classIds, start, 0, INITIAL_SETTLE_STATE);
  const served = servedFrom(result.offered, designIndex);
  const {
    latencyByNodeClass,
    latencySplitByNodeClass,
    latencyP50ByNodeClass,
    failureByNodeClass,
    failureBreakdownByNodeClass,
    truncatedCycleNodeIds,
  } = resolveRoundFacts(designIndex, result.offered, served, classIds);

  return {
    ...result,
    served,
    latencyByNodeClass,
    latencySplitByNodeClass,
    latencyP50ByNodeClass,
    failureByNodeClass,
    failureBreakdownByNodeClass,
    truncatedCycleNodeIds,
  };
}
