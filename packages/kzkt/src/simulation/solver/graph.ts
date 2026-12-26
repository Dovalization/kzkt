import {
  addRequestClassRate,
  getRatesAt,
  type RequestClassRates,
  sumRps,
  sumRpsAt,
} from "./by-request-class";
import { type ServedIteration, serveIteration } from "./ceiling";
import { getCapacityAt, getChargedRpsAt, sumConformingRpsAt } from "./design-index";
import { getPoolCeilingTerms, getStepWaitMsByEdge } from "./iteration-facts";
import { getScaledReplicas } from "./node";
import {
  getAllAttemptLoads,
  getEdgeAttemptedRps,
  getFirstAttemptLoads,
  getNextLoads,
} from "./offered-loads";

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
  served: ServedIteration;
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
 */

export function advanceIteration(
  offered: ReadonlyMap<string, RequestClassRates>,
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  requestClassIds: readonly string[],
  previousSeeds?: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>>,
  startAt?: ReadonlyMap<string, CeilingSearchRoot>,
): IterationResult {
  const servedIteration = serveIteration(
    designIndex,
    offered,
    entries,
    requestClassIds,
    previousSeeds,
    startAt,
  );
  const {
    served,
    ceilings,
    facts,
    ceilingSearchRoots,
    hasCallerHeldAtFullNode,
    next: known,
  } = servedIteration;
  const iteration = { facts, ceilingSearchRoots, hasCallerHeldAtFullNode, served: servedIteration };

  const swept = known ?? getNextLoads(designIndex, entries, ceilings, facts);
  if (swept) return { ...iteration, offered: swept };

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

  return { ...iteration, offered: next };
}

const MAX_ITERATIONS = 64;

const RELATIVE_CONVERGENCE_EPSILON = 0.0001;
const CONVERGENCE_FLOOR_RPS = 0.001;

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

interface SettleState {
  readonly alphaByNode: ReadonlyMap<string, number>;
  readonly previousDelta: ReadonlyMap<string, RequestClassRates> | undefined;
  readonly previousFacts: IterationFacts | undefined;
  readonly loadConvergedLastIteration: boolean;
  readonly calmIterationsByNode: ReadonlyMap<string, number>;
  readonly hasOscillated: boolean;
  readonly previousCeilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  readonly replicaHistory: readonly ReadonlyMap<string, number>[];
  readonly hasCallerHeldAtFullNode: boolean;
  /** References to the last iterations, not copies, so a solve that settles pays only for the array. */
  readonly lastIterations: readonly IterationRecord[];
}

/** One iteration of a solve: what it was offered, what it asked for next, and what it found. */
export interface IterationRecord {
  offered: ReadonlyMap<string, RequestClassRates>;
  undamped: ReadonlyMap<string, RequestClassRates>;
  facts: IterationFacts;
  replicas: ReadonlyMap<string, number>;
}

/** How many iterations a solve that stops at the iteration cap reports on. */
export const RECORDED_ITERATION_COUNT = 16;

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
  lastIterations: [],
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

/** MODEL.md §8 item 30 */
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

const findHighestScoring = (
  nodeIds: readonly string[],
  score: (nodeId: string) => number,
): ScoredNode | undefined =>
  nodeIds.reduce<{ nodeId: string; score: number } | undefined>((best, nodeId) => {
    const value = score(nodeId);
    if (value <= 0) return best;
    return best && best.score >= value ? best : { nodeId, score: value };
  }, undefined);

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
    const conformingRps = sumConformingRpsAt(entry, nodeId, offered);
    const capacity = getCapacityAt(entry, conformingRps);
    if (capacity.effectiveRps <= 0) return 0;

    const chargedRps = getChargedRpsAt(
      entry,
      getRatesAt(nodeId, offered),
      designIndex.writeRequestClassIds,
      conformingRps,
    );
    const utilisation = chargedRps / capacity.effectiveRps;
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

/** A cycle whose load still grew when the solve stopped, by whether a capacity limit is on it. */
/** A cycle that feeds load back into itself: whether any node on it has a capacity limit, and its nodes. */
export interface DivergingCycle {
  kind: "unlimited" | "limited";
  nodeIds: readonly string[];
}

/**
 * The cycle that feeds load back into itself, where there is one. Its calls can be async, so
 * `cycleNodeIds`, which follows the calls that wait, cannot answer this.
 *
 * It reads the last growth, because a cycle that passes less load back each time settles. One node
 * is enough: in a cycle of two, the load reaches each of them every second iteration.
 */
const findDivergingCycle = (
  { nodes, edges }: DesignIndex,
  offered: ReadonlyMap<string, RequestClassRates>,
  previousDelta: ReadonlyMap<string, RequestClassRates> | undefined,
): DivergingCycle | undefined => {
  const isDiverging = (nodeId: string): boolean => {
    const offeredHere = sumRpsAt(nodeId, offered);
    const moved = previousDelta ? Math.abs(sumRpsAt(nodeId, previousDelta)) : 0;
    // An endless load can overflow, and then the ratio is not a number.
    const isSteady = offeredHere <= 0 || moved / offeredHere <= GROWTH_THRESHOLD_RATIO;
    return !isSteady;
  };

  // A node that sends to none of the others, or gets load from none of them, is on no cycle.
  const keepOnCycles = (nodeIds: readonly string[]): readonly string[] => {
    const remaining = new Set(nodeIds);
    const between = edges.filter(
      ({ from, to }) => remaining.has(from.nodeId) && remaining.has(to.nodeId),
    );
    const senders = new Set(between.map((edge) => edge.from.nodeId));
    const receivers = new Set(between.map((edge) => edge.to.nodeId));
    const kept = nodeIds.filter((nodeId) => senders.has(nodeId) && receivers.has(nodeId));
    return kept.length === nodeIds.length ? kept : keepOnCycles(kept);
  };

  // The nodes that a diverging node reaches and that reach it back, so a cycle that settles is left out.
  const keepDivergingLoops = (onCycles: readonly string[]): readonly string[] => {
    const remaining = new Set(onCycles);
    const between = edges.filter(
      ({ from, to }) => remaining.has(from.nodeId) && remaining.has(to.nodeId),
    );
    const listTargets = (nodeId: string): readonly string[] =>
      between.filter(({ from }) => from.nodeId === nodeId).map(({ to }) => to.nodeId);
    const listSources = (nodeId: string): readonly string[] =>
      between.filter(({ to }) => to.nodeId === nodeId).map(({ from }) => from.nodeId);
    const collectReached = (
      start: string,
      listNext: (nodeId: string) => readonly string[],
    ): ReadonlySet<string> => {
      const reached = new Set([start]);
      const visit = (nodeId: string): void => {
        for (const next of listNext(nodeId)) {
          if (reached.has(next)) continue;
          reached.add(next);
          visit(next);
        }
      };
      visit(start);
      return reached;
    };
    const kept = new Set<string>();
    for (const nodeId of onCycles.filter(isDiverging)) {
      const reachedFromIt = collectReached(nodeId, listTargets);
      for (const reachingIt of collectReached(nodeId, listSources)) {
        if (reachedFromIt.has(reachingIt)) kept.add(reachingIt);
      }
    }
    return onCycles.filter((nodeId) => kept.has(nodeId));
  };

  const unlimited = [...nodes]
    .filter(([, entry]) => entry.resolved.replicaCapacityRps <= 0)
    .map(([nodeId]) => nodeId);
  const unlimitedLoop = keepDivergingLoops(keepOnCycles(unlimited));
  if (unlimitedLoop.length > 0) return { kind: "unlimited", nodeIds: unlimitedLoop };
  const limitedLoop = keepDivergingLoops(keepOnCycles([...nodes.keys()]));
  return limitedLoop.length > 0 ? { kind: "limited", nodeIds: limitedLoop } : undefined;
};

export interface LastIteration {
  offered: Map<string, RequestClassRates>;
  iterations: number;
  status: SolveStatus;
  divergence?: Divergence;
  divergingCycle?: DivergingCycle;
  unsettledCycleNodeIds: readonly string[];
  scaleFloors: ReadonlyMap<string, number>;
  /** The last iterations of a solve that stopped at the iteration cap, oldest first. */
  lastIterations?: readonly IterationRecord[];
}

export interface Flow extends LastIteration {
  served: Map<string, RequestClassRates>;
  ceilings: ReadonlyMap<string, number>;
  /**
   * What each node in `ceilings` holds a thread for: the terms the shared-wait pass divided by,
   * where it set the ceiling, and the settled walk's otherwise.
   */
  ceilingTerms: ReadonlyMap<string, CeilingTerms>;
  stepWaits: ReadonlyMap<string, number>;
  latencyByNodeRequestClass: Map<string, Map<string, number>>;
  latencySplitByNodeRequestClass: Map<string, Map<string, LatencySplit>>;
  latencyP50ByNodeRequestClass: Map<string, Map<string, number>>;
  errorRateByNodeRequestClass: Map<string, Map<string, number>>;
  errorBreakdownByNodeRequestClass: Map<string, Map<string, ErrorBreakdown>>;
  cycleNodeIds: readonly string[];
  fullPoolNodeIds: readonly string[];
}

interface SettleResult {
  settled: LastIteration;
  straddledFloors: ReadonlyMap<string, number>;
  hasCallerHeldAtFullNode: boolean;
  seeds: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
  ceilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  /** The last round's serve, where a serve of the converged loads would give the same doubles. */
  lastServed?: ServedIteration;
}

const hasSameKeyOrder = (
  before: ReadonlyMap<string, unknown>,
  after: ReadonlyMap<string, unknown>,
): boolean => {
  const beforeKeys = [...before.keys()];
  return (
    before.size === after.size && [...after.keys()].every((key, index) => beforeKeys[index] === key)
  );
};

const hasSameRates = (
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): boolean =>
  hasSameKeyOrder(before, after) &&
  [...after].every(([key, rate]) => Object.is(before.get(key), rate));

/**
 * Whether a serve of `convergedOffered` would repeat the serve of `lastOffered` to the bit. The loads
 * must be the same doubles in the same order, because a sum over request classes follows that order.
 * The seeds are read only on a wait cycle, and the search roots only where a search starts.
 */
const canReuseLastServe = (
  designIndex: DesignIndex,
  lastOffered: ReadonlyMap<string, RequestClassRates>,
  convergedOffered: ReadonlyMap<string, RequestClassRates>,
  startedAt: ReadonlyMap<string, CeilingSearchRoot>,
  nextStart: ReadonlyMap<string, CeilingSearchRoot>,
): boolean =>
  designIndex.waitCycleNodeIds.size === 0 &&
  startedAt.size === 0 &&
  nextStart.size === 0 &&
  hasSameKeyOrder(lastOffered, convergedOffered) &&
  [...convergedOffered].every(([nodeId, rates]) =>
    hasSameRates(lastOffered.get(nodeId) ?? new Map(), rates),
  );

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
    const divergingCycle = findDivergingCycle(designIndex, offered, state.previousDelta);

    return {
      settled: {
        offered,
        iterations: iteration,
        status,
        // Only when the LOAD half was already settled. Otherwise `status` and
        // `getDivergence` are already reporting why this ran out, and naming the
        // cycle again would put two findings on one fact.
        // The nodes of the cycle, and not each node that waits on it.
        unsettledCycleNodeIds: state.loadConvergedLastIteration
          ? (state.previousFacts?.cycleNodeIds ?? []).filter((nodeId) =>
              designIndex.waitCycleNodeIds.has(nodeId),
            )
          : [],
        ...(divergingCycle ? { divergingCycle } : {}),
        ...(divergence ? { divergence } : {}),
        scaleFloors: new Map(),
        lastIterations: state.lastIterations,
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
    served: servedIteration,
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
  const replicas = getReplicasAt(offered, designIndex);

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
        ...(canReuseLastServe(
          designIndex,
          offered,
          next,
          state.previousCeilingSearchRoots,
          ceilingSearchRoots,
        ) && { lastServed: servedIteration }),
      }
    : settle(designIndex, entries, requestClassIds, next, iteration + 1, {
        alphaByNode,
        previousDelta: undampedDelta,
        previousFacts: facts,
        loadConvergedLastIteration: hasSettledLoad,
        calmIterationsByNode,
        hasOscillated: state.hasOscillated || flipped.size > 0,
        previousCeilingSearchRoots: ceilingSearchRoots,
        replicaHistory: [...state.replicaHistory, replicas],
        hasCallerHeldAtFullNode: state.hasCallerHeldAtFullNode || hasCallerHeldAtFullNode,
        lastIterations: [
          ...state.lastIterations.slice(1 - RECORDED_ITERATION_COUNT),
          { offered, undamped, facts, replicas },
        ],
      });
};

/** MODEL.md §8 items 30 and 32 */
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

/** The storm start where a wait cycle leaves no order of the callers to sweep in. */
const STORM_FACTOR = 20;

/**
 * Where the iteration starts. The calm start is the least load, and the solve
 * settles on the least fixed point. A storm starts above every fixed point, so
 * a solve from there settles on the highest one, which a design with a retry
 * loop can hold after a stall ends.
 */
export type SolveStart = "calm" | "storm";

/**
 * Whether each lap multiplies the wait of a cycle, so that nothing limits it. A lap in each round adds
 * at most one lap to the wait, and a wait past that many laps grew faster.
 */
const hasEndlessWait = (last: IterationFacts, oneLap: IterationFacts): boolean =>
  last.cycleNodeIds.some((nodeId) => {
    const oneLapMs = getRatesAt(nodeId, oneLap.latencyByNodeRequestClass);
    return [...getRatesAt(nodeId, last.latencyByNodeRequestClass)].some(
      ([requestClassId, latencyMs]) =>
        !(latencyMs <= MAX_ITERATIONS * (oneLapMs.get(requestClassId) ?? 0)),
    );
  });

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
      : (getAllAttemptLoads(declaredIndex, entries) ??
        new Map(
          [...calm].map(([nodeId, rates]): [string, RequestClassRates] => [
            nodeId,
            new Map(
              [...rates].map(([requestClassId, rate]) => [requestClassId, rate * STORM_FACTOR]),
            ),
          ]),
        ));

  const {
    settled: result,
    designIndex,
    seeds,
    ceilingSearchRoots,
    lastServed,
  } = settleInPasses(declaredIndex, entries, requestClassIds, start);
  const serveFrom = (previous: typeof seeds) =>
    serveIteration(
      designIndex,
      result.offered,
      entries,
      requestClassIds,
      previous,
      ceilingSearchRoots,
    );
  // The settled seeds, so a re-entry in this last walk reads what the
  // iteration converged on rather than the zero it started from — UNLESS it
  // never converged, in which case the seeds are a multiple of the iteration
  // cap rather than an answer, and one trip round the loop is the honest
  // floor to report beside a finding that says the wait is unbounded.
  const lastSeeds = result.unsettledCycleNodeIds.length > 0 ? undefined : seeds;
  const lastServe = lastServed ?? serveFrom(lastSeeds);
  const { cycleNodeIds: lastCycleNodeIds } = lastServe.facts;
  const canBeEndless = result.status !== "converged" && lastCycleNodeIds.length > 0;
  const oneLapServe = canBeEndless && lastSeeds ? serveFrom(undefined) : undefined;
  const isEndless = oneLapServe !== undefined && hasEndlessWait(lastServe.facts, oneLapServe.facts);
  const previous = isEndless ? undefined : lastSeeds;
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
  } = isEndless ? oneLapServe : lastServe;

  const settledState = { offered: result.offered, served, ceilings, previous, stepWaits };

  return {
    ...result,
    ...(isEndless && { unsettledCycleNodeIds: lastCycleNodeIds }),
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
