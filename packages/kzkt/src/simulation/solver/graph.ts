import {
  addRequestClassRate,
  getRatesAt,
  type RequestClassRates,
  sumRps,
  sumRpsAt,
} from "./by-request-class";
import { getEdgeAttemptedRps, getFirstAttemptLoads, getNextLoads, serveIteration } from "./ceiling";
import { getCapacityAt, sumConformingRpsAt } from "./design-index";
import { getPoolCeilingTerms, getStepWaitMsByEdge } from "./iteration-facts";
import { getScaledReplicas } from "./node";

import type { CeilingSearchRoot } from "./ceiling-search";
import type { DesignIndex } from "./design-index";
import type { CeilingTerms, IterationFacts } from "./iteration-facts";
import type { CycleSeed } from "./walk";
import type { Divergence, ErrorBreakdown, LatencySplit, SolveStatus } from "kzkt/simulation/output";

export interface IterationResult {
  offered: Map<string, RequestClassRates>;
  facts: IterationFacts;
  ceilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  hasCallerHeldAtFullNode: boolean;
}

/**
 * Across rounds: the fixed point load settles to, and the walk that reads it.
 *
 * One iteration is `walk.ts` and the resolved graph is `design-index.ts`; this is
 * the iteration over them — `advanceIteration` is `F(offered)`, `settle` applies it
 * until nothing moves, and `propagate` walks the answer one last time. What one
 * edge does to a single call lives in `edge.ts`, what one node is lives in
 * `node.ts`, and `solve.ts` takes the `Flow` this produces and shapes it into
 * `SolveResult`.
 *
 * **Two fixed points, not one, since latency joined the iteration.** Load is
 * the outer question and always was. A synchronous cycle makes the WAIT
 * self-referential too — a caller waits for a callee waiting for the caller —
 * so `walk.ts` reads last iteration's downstream terms on re-entry and this file
 * asks, separately, whether those stopped moving. `hasLatencyConverged` is that
 * question, and it is asked only where a cycle exists, because everywhere else
 * latency is a pure function of load and the load test already answers it.
 */

/**
 * One fixed-point step, `F(offered)`. Everything downstream of `offered` —
 * served, latency, failure and timeout rates, attempt multipliers — is
 * derived fresh within the iteration rather than carried from the last one, so
 * the fixed point stays well-defined over `offered` alone.
 *
 * The seam retries actually circulate through: each edge's contribution is
 * multiplied by `getAmplification`, sourced from the TARGET's derived
 * failure rate this iteration. `attempts: 1` (the default when no `retry` is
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
 * load to land back on it next iteration — the loop that makes cascading
 * failure and retry storms emergent rather than scripted.
 *
 * No branch on `edge.mode` here. Async edges get exactly the same
 * `getAmplification` treatment as sync ones — a producer retrying a failed
 * publish is real load — sourced from `resolveIterationFacts`, which computes a
 * result for every node regardless of how (or whether) it's walk-reachable.
 * What keeps an UNAWAITED async edge out of the caller's latency and failure
 * rate is `DesignIndex.awaitedEdges` excluding it from the walk's own
 * recursion, not a check here. `awaited: true` puts it back in that set —
 * see `Edge.awaited` — and this function needs no change to honour that,
 * because it was never looking at `mode` to begin with.
 */
export function advanceIteration(
  offered: ReadonlyMap<string, RequestClassRates>,
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  requestClassIds: readonly string[],
  previousSeeds?: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>>,
  startAt?: ReadonlyMap<string, CeilingSearchRoot>,
): IterationResult {
  const {
    served,
    ceilings,
    facts,
    ceilingSearchRoots,
    hasCallerHeldAtFullNode,
    next: known,
  } = serveIteration(designIndex, offered, entries, requestClassIds, previousSeeds, startAt);

  const swept = known ?? getNextLoads(designIndex, entries, ceilings, facts);
  if (swept) return { offered: swept, facts, ceilingSearchRoots, hasCallerHeldAtFullNode };

  const next = new Map<string, RequestClassRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  designIndex.edges.forEach((edge) => {
    const sourceServed = served.get(edge.from.nodeId);
    const target = next.get(edge.to.nodeId);
    if (!sourceServed || !target) return;

    sourceServed.forEach((rate, requestClassId) => {
      const load = getEdgeAttemptedRps(edge, requestClassId, rate, designIndex, facts);
      if (load !== 0) addRequestClassRate(target, requestClassId, load);
    });
  });

  return { offered: next, facts, ceilingSearchRoots, hasCallerHeldAtFullNode };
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
 * Relative and per request class rather than absolute and request-class-blind, over the
 * union of both rounds' request class keys. `0.0001` is chosen so its crossover
 * against the old flat `0.5` sits at exactly 5,000 rps — tighter below that,
 * looser above it, which is the tradeoff `tests/solver-parity.test.ts` exists
 * to check. The floor exists only so the check stays finite near zero
 * traffic; at this magnitude it never binds inside the fixture range.
 *
 * Tested against the UNDAMPED next iteration — the residual `F(x) − x` — never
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
  offered: ReadonlyMap<string, RequestClassRates>,
  undampedDelta: ReadonlyMap<string, RequestClassRates>,
  nodeIds: readonly string[],
): boolean =>
  nodeIds.every((nodeId) => {
    const before = getRatesAt(nodeId, offered);

    return [...getRatesAt(nodeId, undampedDelta)].every(
      ([requestClassId, delta]) =>
        Math.abs(delta) / Math.max(before.get(requestClassId) ?? 0, CONVERGENCE_FLOOR_RPS) <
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
const hasLatencyConverged = (
  previous: IterationFacts | undefined,
  current: IterationFacts,
  cycleNodeIds: readonly string[],
): boolean => {
  if (cycleNodeIds.length === 0) return true;
  if (!previous) return false;

  return cycleNodeIds.every((nodeId) => {
    const before = getRatesAt(nodeId, previous.latencyByNodeRequestClass);
    const after = getRatesAt(nodeId, current.latencyByNodeRequestClass);
    const requestClassIds = new Set([...before.keys(), ...after.keys()]);

    return [...requestClassIds].every((requestClassId) => {
      const beforeValue = before.get(requestClassId) ?? 0;
      const afterValue = after.get(requestClassId) ?? 0;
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
 * Each node has its own α. It starts at 1 (no damping), halves on a iteration
 * where that node flips, and doubles back after a calm iteration. A node that
 * never flips takes the undamped value exactly, so a flip at one end of a
 * large design no longer slows the rest of it. Every feedback signal in this model is a function of node totals and every stage
 * is non-decreasing, so started from the minimum state a design that never
 * oscillates reaches a non-decreasing, convergent sequence on its own —
 * damping exists for the non-monotonicity this model was built with:
 * per request class `fanout`/`share`/`carries` combined with proportional
 * shedding, where one request class's growth can push another's served share down
 * enough that a downstream total falls while an upstream one rises.
 *
 * It is no longer the only one. Autoscaling (`getCapacityAt`) makes
 * `effectiveRps` a `ceil` step in offered load, so shedding and the walk's ρ
 * are sawtooth in it — negative feedback with a discontinuity, which does not
 * guarantee a fixed point exists. `MODEL.md` §8 item 30 is a design with none,
 * and `settleInPasses` is what the solve does there.
 */
interface SettleState {
  readonly alphaByNode: ReadonlyMap<string, number>;
  readonly previousDelta: ReadonlyMap<string, RequestClassRates> | undefined;
  /**
   * The last iteration's walked answer, which the next iteration's cycle re-entries
   * read and which its latency-convergence test compares against.
   *
   * `undefined` on the first iteration, which is what makes that iteration — and every
   * iteration of every acyclic design, where no re-entry ever happens — identical
   * to the pre-iteration behaviour.
   */
  readonly previousFacts: IterationFacts | undefined;
  /**
   * Whether the LOAD test passed on the iteration just finished.
   *
   * Read only at the cap, and it is what tells the two ways of running out
   * apart. Load still moving is `growing`/`oscillating`/`unfinished` and
   * `getDivergence` names the node; load settled while latency kept climbing is
   * a different fact with a different repair, and reporting it as "still
   * settling" would understate a cycle that never ends.
   */
  readonly loadConvergedLastIteration: boolean;
  /** Each node's rounds in a row with no sign flip, toward the next time its damping eases. */
  readonly calmIterationsByNode: ReadonlyMap<string, number>;
  /** Whether any iteration flipped, which is what the cap reads as oscillation. */
  readonly hasOscillated: boolean;
  /** The roots of the last iteration's ceiling searches, where this iteration's searches start. */
  readonly previousCeilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  /** Each autoscaled node's replicas in each iteration so far, oldest first. */
  readonly replicaHistory: readonly ReadonlyMap<string, number>[];
  /** Whether a full node that callers share held one of them back in any iteration. */
  readonly hasCallerHeldAtFullNode: boolean;
}

const INITIAL_SETTLE_STATE: SettleState = {
  alphaByNode: new Map(),
  previousDelta: undefined,
  previousFacts: undefined,
  loadConvergedLastIteration: false,
  calmIterationsByNode: new Map(),
  hasOscillated: false,
  previousCeilingSearchRoots: new Map(),
  replicaHistory: [],
  hasCallerHeldAtFullNode: false,
};

const getReplicasAt = (
  offered: ReadonlyMap<string, RequestClassRates>,
  designIndex: DesignIndex,
): Map<string, number> =>
  new Map(
    [...designIndex.nodes]
      .filter(([, entry]) => entry.node.autoscale !== undefined)
      .map(([nodeId, entry]) => [
        nodeId,
        getScaledReplicas(entry.node, entry.resolved, sumConformingRpsAt(entry, nodeId, offered)),
      ]),
  );

/**
 * The most replicas of each node whose fleet rose and then fell in the last
 * half of the pass, counted from its first rise there. The first half is the
 * solve on its way to the step, and a fleet that moved only there straddles
 * no step. A fall before any rise says nothing about a step either.
 */
const getReplicaFloors = (history: readonly ReadonlyMap<string, number>[]): Map<string, number> =>
  new Map(
    [...(history[0]?.keys() ?? [])].flatMap((nodeId) => {
      const lastHalf = history.slice(Math.floor(history.length / 2));
      const counts = lastHalf.map((replicas) => replicas.get(nodeId) ?? 0);
      const firstRise = counts.findIndex(
        (count, iteration) => iteration > 0 && count > (counts[iteration - 1] ?? count),
      );
      const afterRise = firstRise < 0 ? [] : counts.slice(firstRise - 1);
      const hasFallen = afterRise.some(
        (count, iteration) => iteration > 0 && count < (afterRise[iteration - 1] ?? count),
      );
      return hasFallen ? [[nodeId, Math.max(...afterRise)] as const] : [];
    }),
  );

/**
 * The floors of `floors` on the fleets that no other fleet of `floors` sends
 * load to. A fleet below such a fleet rises and falls with it, and it can need
 * no floor of its own. Two fleets that send load to each other keep both.
 */
const buildFirstCallerFloors = (
  designIndex: DesignIndex,
  floors: ReadonlyMap<string, number>,
): Map<string, number> => {
  const collectReachableNodes = (nodeId: string, reached: Set<string>): Set<string> => {
    designIndex.edges
      .filter((edge) => edge.from.nodeId === nodeId && !reached.has(edge.to.nodeId))
      .forEach((edge) => {
        reached.add(edge.to.nodeId);
        collectReachableNodes(edge.to.nodeId, reached);
      });
    return reached;
  };
  const reachedByNode = new Map(
    [...floors.keys()].map(
      (nodeId) => [nodeId, collectReachableNodes(nodeId, new Set<string>())] as const,
    ),
  );

  return new Map(
    [...floors].filter(
      ([nodeId]) =>
        ![...floors.keys()].some(
          (callerId) =>
            callerId !== nodeId &&
            reachedByNode.get(callerId)?.has(nodeId) === true &&
            reachedByNode.get(nodeId)?.has(callerId) !== true,
        ),
    ),
  );
};

/**
 * The design index with a floor of replicas on each node in `floors`.
 *
 * A scaler that adds a replica can lower its own load, because the larger fleet
 * times out less and so is retried less. Where the load then falls below the
 * step, no fleet is a fixed point, and the scaler adds and removes the replica
 * in turn. A real scaler with a lower threshold to scale in keeps the larger
 * fleet, and so does the solve. `MODEL.md` §8 item 30.
 */
export const withScaleFloors = (
  designIndex: DesignIndex,
  floors: ReadonlyMap<string, number>,
): DesignIndex =>
  floors.size === 0
    ? designIndex
    : {
        ...designIndex,
        nodes: new Map(
          [...designIndex.nodes].map(([nodeId, entry]) => {
            const floor = floors.get(nodeId);
            const node = floor === undefined ? entry.node : { ...entry.node, replicas: floor };
            return [nodeId, { ...entry, node }] as const;
          }),
        ),
      };

/**
 * A sign flip in any node's, for any request class's, iteration-over-iteration delta.
 *
 * Per request class rather than on node totals, because the model's one
 * oscillation source IS per request class — share/`carries`/fan-out against
 * proportional shedding — and that mechanism can flip two request classes in
 * antiphase while their node's total holds perfectly flat. Watching totals
 * would let exactly the oscillation damping exists for walk past the
 * detector, and the cap would then misreport it as `unfinished` rather than
 * `oscillating`.
 */
export const isOscillating = (
  previous: ReadonlyMap<string, RequestClassRates> | undefined,
  current: ReadonlyMap<string, RequestClassRates>,
  offered?: ReadonlyMap<string, RequestClassRates>,
): boolean => buildFlippedNodeIds(previous, current, offered).size > 0;

/** The nodes with a sign flip in any request class, by the test of `isOscillating`. */
const buildFlippedNodeIds = (
  previous: ReadonlyMap<string, RequestClassRates> | undefined,
  current: ReadonlyMap<string, RequestClassRates>,
  offered?: ReadonlyMap<string, RequestClassRates>,
): Set<string> => {
  if (previous === undefined) return new Set();
  const getRelativeDelta = (nodeId: string, requestClassId: string, delta: number): number =>
    offered === undefined
      ? Infinity
      : Math.abs(delta) /
        Math.max(offered.get(nodeId)?.get(requestClassId) ?? 0, CONVERGENCE_FLOOR_RPS);
  const largest = Math.max(
    0,
    ...[...current].flatMap(([nodeId, deltas]) =>
      [...deltas].map(([requestClassId, delta]) => getRelativeDelta(nodeId, requestClassId, delta)),
    ),
  );
  const counts = Math.max(RELATIVE_CONVERGENCE_EPSILON, FLIP_SHARE * largest);

  return new Set(
    [...current]
      .filter(([nodeId, deltas]) =>
        [...deltas].some(([requestClassId, delta]) => {
          const previousValue = previous.get(nodeId)?.get(requestClassId) ?? 0;
          return (
            getRelativeDelta(nodeId, requestClassId, delta) >= counts &&
            previousValue !== 0 &&
            delta !== 0 &&
            Math.sign(delta) !== Math.sign(previousValue)
          );
        }),
      )
      .map(([nodeId]) => nodeId),
  );
};

/** The share of the iteration's largest residual below which a sign flip does not damp. */
const FLIP_SHARE = 0.1;

const getNextDampingFactor = (
  current: number,
  oscillating: boolean,
  calmIterations: number,
): number => {
  if (oscillating) return Math.max(0.125, current === 1 ? 0.5 : current / 2);
  return calmIterations >= CALM_ROUNDS_TO_EASE ? Math.min(1, current * 2) : current;
};

/**
 * How many rounds in a row with no flip double the damping back toward `1`.
 *
 * A thread-pool ceiling makes the map non-monotone: once a pool binds, more
 * load downstream means less served upstream, so the first rounds flip while
 * the ceilings appear. Without easing, α stays at its floor for the rest of the
 * solve, and a tail that would close in a few rounds closes by an eighth of the
 * gap each iteration.
 */
const CALM_ROUNDS_TO_EASE = 1;

/**
 * `after − before` per request class, over the union of both maps' keys — every
 * request class `before` names first, in its order, then any `after` introduced.
 * Key order is load-bearing: `classifyStalledStatus` and `getDivergence` sum
 * these, and a floating-point sum depends on the order of its terms.
 */
const getRequestClassDeltas = (
  before: RequestClassRates,
  after: RequestClassRates,
): RequestClassRates => {
  const deltas: RequestClassRates = new Map();

  before.forEach((beforeValue, requestClassId) => {
    deltas.set(requestClassId, (after.get(requestClassId) ?? 0) - beforeValue);
  });
  after.forEach((afterValue, requestClassId) => {
    if (!deltas.has(requestClassId)) deltas.set(requestClassId, afterValue);
  });

  return deltas;
};

const toUndampedDelta = (
  offered: ReadonlyMap<string, RequestClassRates>,
  undamped: ReadonlyMap<string, RequestClassRates>,
  nodeIds: readonly string[],
): Map<string, RequestClassRates> =>
  new Map(
    nodeIds.map(
      (nodeId) =>
        [
          nodeId,
          getRequestClassDeltas(getRatesAt(nodeId, offered), getRatesAt(nodeId, undamped)),
        ] as const,
    ),
  );

/**
 * `offered + α(F(offered) − offered)`, elementwise over every request class, with each
 * node's own α.
 *
 * A node at `α === 1` takes `undamped` directly rather than through this
 * arithmetic, and that is load-bearing, not a style choice:
 * `before + 1×(after−before)` is not always bit-identical to `after` in
 * floating point, so without that branch a node that never oscillates could
 * still drift in its last digit from the damping algebra alone, breaking
 * parity silently.
 */
const applyDamping = (
  offered: ReadonlyMap<string, RequestClassRates>,
  undamped: ReadonlyMap<string, RequestClassRates>,
  alphaByNode: ReadonlyMap<string, number>,
  nodeIds: readonly string[],
  requestClassIds: readonly string[],
): Map<string, RequestClassRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const alpha = alphaByNode.get(nodeId) ?? 1;
      const before = offered.get(nodeId) ?? new Map<string, number>();
      const after = undamped.get(nodeId) ?? new Map<string, number>();
      if (alpha === 1) return [nodeId, after] as const;
      const damped: RequestClassRates = new Map(
        requestClassIds.map((requestClassId) => {
          const beforeValue = before.get(requestClassId) ?? 0;
          const afterValue = after.get(requestClassId) ?? 0;
          return [requestClassId, beforeValue + alpha * (afterValue - beforeValue)];
        }),
      );
      return [nodeId, damped] as const;
    }),
  );

/**
 * How much the total offered load is still moving, iteration over iteration, as a
 * fraction of the total itself — the signal that tells a stalled iteration
 * apart from a merely slow one.
 */
const GROWTH_THRESHOLD_RATIO = 0.01;

/**
 * Which of the three ways an iteration can fail to settle within budget.
 *
 * A flip first: an iteration that flipped at any iteration is `oscillating`,
 * whether or not it also trends in one direction. Damping eases back after a
 * calm iteration, so whether it is still on at the cap no longer says whether the
 * iteration flipped. Otherwise, compare the final iteration's movement against the
 * current total — still growing by more than `GROWTH_THRESHOLD_RATIO` is
 * `growing`; anything smaller is `unfinished`, a design that is basically flat
 * but has not yet crossed the (deliberately strict) relative-epsilon threshold.
 */
export const classifyStalledStatus = (
  hasOscillated: boolean,
  offered: ReadonlyMap<string, RequestClassRates>,
  previousDelta: ReadonlyMap<string, RequestClassRates> | undefined,
  nodeIds: readonly string[],
): Exclude<SolveStatus, "converged"> => {
  if (hasOscillated) return "oscillating";

  const totalOffered = nodeIds.reduce((sum, nodeId) => sum + sumRpsAt(nodeId, offered), 0);
  // Net per node — the growth question is about load still arriving, and a
  // per request class rebalance that cancels within a node is not growth.
  const totalDelta = previousDelta
    ? [...previousDelta.values()].reduce((sum, deltas) => sum + Math.abs(sumRps(deltas)), 0)
    : 0;

  return totalOffered > 0 && totalDelta / totalOffered > GROWTH_THRESHOLD_RATIO
    ? "diverging"
    : "unfinished";
};

interface ScoredNode {
  nodeId: string;
  score: number;
}

/**
 * The highest-scoring node, or nothing when none scores above zero.
 *
 * Absence is `undefined` rather than a `{ nodeId: "" }` sentinel: an empty id
 * reads as a node, and the "did anything win" test then hides inside a falsy
 * string check that a real id could in principle fail.
 */
const findHighestScoring = (
  nodeIds: readonly string[],
  score: (nodeId: string) => number,
): ScoredNode | undefined =>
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
export const getDivergence = (
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, RequestClassRates>,
  previousDelta: ReadonlyMap<string, RequestClassRates> | undefined,
): Divergence | undefined => {
  const nodeIds = [...designIndex.nodes.keys()];

  const mostOverCapacity = findHighestScoring(nodeIds, (nodeId) => {
    const entry = designIndex.nodes.get(nodeId);
    if (!entry) return 0;

    // At the load it is actually carrying, so a node whose policy grew it is
    // not reported as the one that diverged when it was the only one keeping up.
    const offeredHere = sumRpsAt(nodeId, offered);
    const capacity = getCapacityAt(entry, sumConformingRpsAt(entry, nodeId, offered));
    if (capacity.effectiveRps <= 0) return 0;

    // AT or past its ceiling, not merely on the way there. `findHighestScoring`
    // accepts any positive score, so a 70-node acyclic chain reported its first
    // node as over-capacity at 17% — the arm claimed the word on the strength
    // of the node being busiest rather than being full.
    // scope-simulation-audit P2.
    const utilisation = offeredHere / capacity.effectiveRps;
    return utilisation >= 1 ? utilisation : 0;
  });

  if (mostOverCapacity) {
    return {
      kind: "over-capacity",
      nodeId: mostOverCapacity.nodeId,
      trafficIntensity: mostOverCapacity.score,
    };
  }

  const busiest = findHighestScoring(nodeIds, (nodeId) => sumRpsAt(nodeId, offered));
  if (!busiest) return undefined;

  // `busiest.score` is its offered total, positive by construction — so this
  // needs no divide-by-zero guard.
  const movedThisIteration = previousDelta ? Math.abs(sumRpsAt(busiest.nodeId, previousDelta)) : 0;

  return {
    kind: "growth-per-iteration",
    nodeId: busiest.nodeId,
    growthPerIteration: movedThisIteration / busiest.score,
  };
};

/**
 * Where the iteration stopped, and why. All `settle` can answer on its own:
 * everything derived FROM the fixed point — served rates, latency, failure —
 * is walked once afterwards, by `propagate`.
 */
export interface LastIteration {
  offered: Map<string, RequestClassRates>;
  iterations: number;
  status: SolveStatus;
  /** Which node to blame, and in what sense. Absent when it settled. */
  divergence?: Divergence;
  /**
   * Nodes on a synchronous cycle whose LATENCY was still moving at the cap.
   *
   * Empty when the iteration settled, and empty on every acyclic design. It is
   * a second fixed point rather than a second opinion about the first:
   * `status` is about load, and a cycle's latency can climb for ever while its
   * load sits perfectly still — which is what happens when nothing on the loop
   * declares a timeout, since a caller waits for a callee that is waiting for
   * it.
   */
  unsettledCycleNodeIds: readonly string[];
  /** The floor of replicas each node holds because its scaler had no fixed point. */
  scaleFloors: ReadonlyMap<string, number>;
}

/** The fixed point, plus everything derived from it in one post-settle walk. */
export interface Flow extends LastIteration {
  served: Map<string, RequestClassRates>;
  /** The nodes whose thread pool binds at the settled load, at the rate each one lets through. */
  ceilings: ReadonlyMap<string, number>;
  /**
   * What each node in `ceilings` holds a thread for: the terms the shared-wait pass divided by,
   * where it set the ceiling, and the settled walk's otherwise.
   */
  ceilingTerms: ReadonlyMap<string, CeilingTerms>;
  /** `IterationState.stepWaits`, as the settled iteration set them. */
  stepWaits: ReadonlyMap<string, number>;
  latencyByNodeRequestClass: Map<string, Map<string, number>>;
  latencySplitByNodeRequestClass: Map<string, Map<string, LatencySplit>>;
  latencyP50ByNodeRequestClass: Map<string, Map<string, number>>;
  errorRateByNodeRequestClass: Map<string, Map<string, number>>;
  errorBreakdownByNodeRequestClass: Map<string, Map<string, ErrorBreakdown>>;
  /** Every node the walk found on a synchronous cycle, settled or not. */
  cycleNodeIds: readonly string[];
  /** The nodes with no ceiling whose pool is at its limit at the settled load. */
  fullPoolNodeIds: readonly string[];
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
  settled: LastIteration;
  /** At the cap of an `oscillating` solve, the floors of the scalers that rose and then fell. */
  straddledFloors: ReadonlyMap<string, number>;
  /** At that cap, whether a full node that callers share held one of them back in any iteration. */
  hasCallerHeldAtFullNode: boolean;
  seeds: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
  ceilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
}

const settle = (
  designIndex: DesignIndex,
  entries: Map<string, RequestClassRates>,
  requestClassIds: readonly string[],
  offered: Map<string, RequestClassRates>,
  iteration: number,
  state: SettleState,
): SettleResult => {
  const nodeIds = [...designIndex.nodes.keys()];

  if (iteration >= MAX_ITERATIONS) {
    const status = classifyStalledStatus(
      state.hasOscillated,
      offered,
      state.previousDelta,
      nodeIds,
    );
    const divergence = getDivergence(designIndex, offered, state.previousDelta);

    return {
      settled: {
        offered,
        iterations: iteration,
        status,
        // Only when the LOAD half was already settled. Otherwise `status` and
        // `getDivergence` are already reporting why this ran out, and naming the
        // cycle again would put two findings on one fact.
        unsettledCycleNodeIds: state.loadConvergedLastIteration
          ? (state.previousFacts?.cycleNodeIds ?? [])
          : [],
        ...(divergence ? { divergence } : {}),
        scaleFloors: new Map(),
      },
      straddledFloors:
        status === "oscillating" ? getReplicaFloors(state.replicaHistory) : new Map(),
      hasCallerHeldAtFullNode: status === "oscillating" && state.hasCallerHeldAtFullNode,
      seeds: state.previousFacts?.cycleSeeds,
      ceilingSearchRoots: state.previousCeilingSearchRoots,
    };
  }

  const {
    offered: undamped,
    facts,
    ceilingSearchRoots,
    hasCallerHeldAtFullNode,
  } = advanceIteration(
    offered,
    designIndex,
    entries,
    requestClassIds,
    state.previousFacts?.cycleSeeds,
    state.previousCeilingSearchRoots,
  );
  const undampedDelta = toUndampedDelta(offered, undamped, nodeIds);
  const flipped = buildFlippedNodeIds(state.previousDelta, undampedDelta, offered);
  const alphaByNode = new Map(
    nodeIds.map((nodeId) => [
      nodeId,
      getNextDampingFactor(
        state.alphaByNode.get(nodeId) ?? 1,
        flipped.has(nodeId),
        state.calmIterationsByNode.get(nodeId) ?? 0,
      ),
    ]),
  );
  const calmIterationsByNode = new Map(
    nodeIds.map((nodeId) => {
      const calmIterations = state.calmIterationsByNode.get(nodeId) ?? 0;
      return [
        nodeId,
        flipped.has(nodeId) || calmIterations >= CALM_ROUNDS_TO_EASE ? 0 : calmIterations + 1,
      ];
    }),
  );
  const next = applyDamping(offered, undamped, alphaByNode, nodeIds, requestClassIds);

  // Converged means the RESIDUAL is small — offered against F(offered), not
  // against the damped step. See the note on the epsilon above.
  //
  // And, on a design with a synchronous cycle, that latency has stopped moving
  // too. Load can settle while latency is still climbing — a cycle with no
  // retries feeds nothing back into load at all — so stopping on the load test
  // alone would report a cycle's first or second pass as its answer.
  const hasSettledLoad = hasConverged(offered, undampedDelta, nodeIds);
  const hasSettled =
    hasSettledLoad && hasLatencyConverged(state.previousFacts, facts, facts.cycleNodeIds);

  return hasSettled
    ? {
        settled: {
          offered: next,
          iterations: iteration + 1,
          status: "converged",
          unsettledCycleNodeIds: [],
          scaleFloors: new Map(),
        },
        straddledFloors: new Map(),
        hasCallerHeldAtFullNode: false,
        seeds: facts.cycleSeeds,
        ceilingSearchRoots,
      }
    : settle(designIndex, entries, requestClassIds, next, iteration + 1, {
        alphaByNode,
        previousDelta: undampedDelta,
        previousFacts: facts,
        loadConvergedLastIteration: hasSettledLoad,
        calmIterationsByNode,
        hasOscillated: state.hasOscillated || flipped.size > 0,
        previousCeilingSearchRoots: ceilingSearchRoots,
        replicaHistory: [...state.replicaHistory, getReplicasAt(offered, designIndex)],
        hasCallerHeldAtFullNode: state.hasCallerHeldAtFullNode || hasCallerHeldAtFullNode,
      });
};

/**
 * `settle`, and up to two passes more where the first pass ended `oscillating`.
 * Where a scaler rose and then fell, one pass holds its most replicas as its
 * floor, from where the solve stopped. Where a full node that callers share
 * held one of them back, the last pass starts again on the declared fleet, and
 * that caller keeps the ceiling of its search.
 *
 * A pass is kept only where it settles the solve, and the answer is else the
 * first pass. `iterations` counts each pass. `MODEL.md` §8 items 30 and 32.
 */
const settleInPasses = (
  declaredIndex: DesignIndex,
  entries: Map<string, RequestClassRates>,
  requestClassIds: readonly string[],
  start: Map<string, RequestClassRates>,
): SettleResult & { designIndex: DesignIndex } => {
  const declared = settle(declaredIndex, entries, requestClassIds, start, 0, INITIAL_SETTLE_STATE);
  if (declared.settled.status !== "oscillating") return { ...declared, designIndex: declaredIndex };

  const firstCallerFloors = buildFirstCallerFloors(declaredIndex, declared.straddledFloors);
  const settleWith = (floors: ReadonlyMap<string, number>) => {
    const flooredIndex = withScaleFloors(declaredIndex, floors);
    return {
      floors,
      flooredIndex,
      pass: settle(
        flooredIndex,
        entries,
        requestClassIds,
        declared.settled.offered,
        0,
        INITIAL_SETTLE_STATE,
      ),
    };
  };
  const firstCallersPass =
    firstCallerFloors.size > 0 && firstCallerFloors.size < declared.straddledFloors.size
      ? settleWith(firstCallerFloors)
      : undefined;
  const allFleetsPass =
    declared.straddledFloors.size > 0 && firstCallersPass?.pass.settled.status !== "converged"
      ? settleWith(declared.straddledFloors)
      : undefined;
  const flooredIterations =
    declared.settled.iterations +
    (firstCallersPass?.pass.settled.iterations ?? 0) +
    (allFleetsPass?.pass.settled.iterations ?? 0);
  const floored = [firstCallersPass, allFleetsPass].find(
    (candidate) => candidate?.pass.settled.status === "converged",
  );
  if (floored) {
    return {
      ...floored.pass,
      settled: {
        ...floored.pass.settled,
        iterations: flooredIterations,
        scaleFloors: floored.floors,
      },
      designIndex: floored.flooredIndex,
    };
  }

  const searchedIndex = { ...declaredIndex, shouldKeepSearchCeilingAtFullNode: true };
  const searched = declared.hasCallerHeldAtFullNode
    ? settle(searchedIndex, entries, requestClassIds, start, 0, INITIAL_SETTLE_STATE)
    : undefined;
  const iterations = flooredIterations + (searched?.settled.iterations ?? 0);

  return searched?.settled.status === "converged"
    ? { ...searched, settled: { ...searched.settled, iterations }, designIndex: searchedIndex }
    : { ...declared, settled: { ...declared.settled, iterations }, designIndex: declaredIndex };
};

/** How many times its load of the calm start each node is offered when the solve starts from a storm. */
const STORM_FACTOR = 20;

/**
 * Where the iteration starts. The calm start is the least load, and the solve
 * settles on the least fixed point. A storm starts above every fixed point, so
 * a solve from there settles on the highest one, which a design with a retry
 * loop can hold after a stall ends.
 */
export type SolveStart = "calm" | "storm";

export function propagate(
  declaredIndex: DesignIndex,
  entries: Map<string, RequestClassRates>,
  requestClassIds: readonly string[],
  from: SolveStart = "calm",
): Flow {
  const calm =
    getFirstAttemptLoads(declaredIndex, entries) ??
    new Map<string, RequestClassRates>(
      [...declaredIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
    );
  const start =
    from === "calm"
      ? calm
      : new Map(
          [...calm].map(([nodeId, rates]): [string, RequestClassRates] => [
            nodeId,
            new Map(
              [...rates].map(([requestClassId, rate]) => [requestClassId, rate * STORM_FACTOR]),
            ),
          ]),
        );

  const {
    settled: result,
    designIndex,
    seeds,
    ceilingSearchRoots,
  } = settleInPasses(declaredIndex, entries, requestClassIds, start);
  const previous = result.unsettledCycleNodeIds.length > 0 ? undefined : seeds;
  const {
    served,
    ceilings,
    sharedWaitTerms,
    stepWaits,
    facts: {
      latencyByNodeRequestClass,
      latencySplitByNodeRequestClass,
      latencyP50ByNodeRequestClass,
      errorRateByNodeRequestClass,
      errorBreakdownByNodeRequestClass,
      cycleNodeIds,
      fullPoolNodeIds,
    },
    // The settled seeds, so a re-entry in this last walk reads what the
    // iteration converged on rather than the zero it started from — UNLESS it
    // never converged, in which case the seeds are a multiple of the iteration
    // cap rather than an answer, and one trip iteration the loop is the honest
    // floor to report beside a finding that says the wait is unbounded.
  } = serveIteration(
    designIndex,
    result.offered,
    entries,
    requestClassIds,
    previous,
    ceilingSearchRoots,
  );

  const settledState = { offered: result.offered, served, ceilings, previous, stepWaits };

  return {
    ...result,
    served,
    ceilings,
    ceilingTerms: new Map([
      ...getPoolCeilingTerms(
        designIndex,
        settledState,
        [...ceilings.keys()].filter((nodeId) => !sharedWaitTerms.has(nodeId)),
      ),
      ...sharedWaitTerms,
    ]),
    stepWaits: getStepWaitMsByEdge(designIndex, settledState),
    latencyByNodeRequestClass,
    latencySplitByNodeRequestClass,
    latencyP50ByNodeRequestClass,
    errorRateByNodeRequestClass,
    errorBreakdownByNodeRequestClass,
    cycleNodeIds,
    fullPoolNodeIds,
  };
}
