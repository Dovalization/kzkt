import {
  addRequestClassRate,
  getRatesAt,
  type RequestClassRates,
  scaleRates,
  sumRps,
  sumRpsAt,
} from "./by-request-class";
import {
  type CeilingSearchRoot,
  findPoolCeilingBracket,
  findPoolCeilingPoint,
  type Point,
  type PoolSearch,
  STEP_MARGIN,
  type Switch,
} from "./ceiling-search";
import {
  getCapacityAt,
  getChargedRpsAt,
  getConformingRates,
  getThroughputAt,
  getThroughputByNode,
  sumConformingRpsAt,
} from "./design-index";
import {
  getAmplification,
  getEdgeAttempts,
  getEdgeBaseRps,
  getEdgeErrorRate,
  getEdgeRetryBudgetShare,
} from "./edge";
import {
  type CeilingTerms,
  type IterationFacts,
  listEffectiveHoldingTimeMeanMs,
  resolveIterationFacts,
  resolveIterationFactsAfterChange,
  resolveIterationFactsAndHolds,
} from "./iteration-facts";
import { getNextScaleRps, getScaledReplicas } from "./node";
import { findSharedWaits } from "./shared-wait";
import { type CycleSeed } from "./walk";

import type { DesignIndex } from "./design-index";
import type { Edge } from "kzkt/design/design";

/**
 * What one round serves: each node at the lower of its rate and its thread
 * pool over its hold.
 *
 * The rate half is `getThroughputByNode`, a function of the node alone. The pool half
 * is not: a node's hold includes its wait on what it calls, and that wait
 * depends on how much the node itself sends there. A ceiling read from last
 * round's hold therefore lags its own effect and bounces between rounds. So
 * each round solves every ceiling inside itself, from the offered rates of that
 * round, and the fixed point stays a function of offered load alone.
 */

const EMPTY_POOL_CEILINGS: ReadonlyMap<string, number> = new Map();

/** Two sums of one rate differ by less than this share of it. */
const SAME_RATE = 1e-12;

/** The share of its rate a pool has to spare, in the round's own walk, for the round to ask it for no ceiling. */
const CERTAINTY_MARGIN = 0.05;
/**
 * The share of its rate a pool has to spare, in a trial of one of its callers,
 * for the trial to leave it without a ceiling and not ask for one.
 */
const VERIFY_MARGIN = 0.02;

/** The share of a load by which two rounds can differ and still be walked as one. */
const SAME_LOAD = 1e-3;

const EMPTY_STARTS: ReadonlyMap<string, CeilingSearchRoot> = new Map();
const EMPTY_CEILING_TERMS: ReadonlyMap<string, CeilingTerms> = new Map();

export interface ServedIteration {
  served: Map<string, RequestClassRates>;
  /** The nodes whose thread pool binds, at the rate each one lets through. */
  ceilings: ReadonlyMap<string, number>;
  /** `PoolCeilingSolution.sharedWaitTerms`, for the ceilings this round set at a shared wait. */
  sharedWaitTerms: ReadonlyMap<string, CeilingTerms>;
  /** `IterationState.stepWaits`, as the round set them. */
  stepWaits: ReadonlyMap<string, number>;
  facts: IterationFacts;
  /** Each root the round searched, binding or not: where the next round starts each search. */
  ceilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  /** A node that two or more callers share was full, and it held one of them back. */
  hasCallerHeldAtFullNode: boolean;
  /** The loads of the next round, where the round already worked them out. */
  next?: Map<string, RequestClassRates>;
}

export function serveIteration(
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, RequestClassRates>,
  entries: ReadonlyMap<string, RequestClassRates>,
  requestClassIds: readonly string[],
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined,
  startAt: ReadonlyMap<string, CeilingSearchRoot> = EMPTY_STARTS,
): ServedIteration {
  const capacityOnlyServed = getThroughputByNode(offered, designIndex);
  const capacityOnlyState = {
    offered,
    served: capacityOnlyServed,
    ceilings: EMPTY_POOL_CEILINGS,
    previous,
  };
  const pooled = designIndex.callersFirst
    ? [...designIndex.nodes.keys()].filter(
        (nodeId) => hasThreadPool(designIndex, nodeId) && sumRpsAt(nodeId, offered) > 0,
      )
    : [];
  const {
    facts: capacityOnlyFacts,
    holds,
    walked,
  } = resolveIterationFactsAndHolds(designIndex, capacityOnlyState, requestClassIds, pooled);
  const next = designIndex.callersFirst
    ? getNextLoads(designIndex, entries, EMPTY_POOL_CEILINGS, capacityOnlyFacts)
    : undefined;
  const withRoom = findPoolsWithRoom(designIndex, capacityOnlyState, pooled, holds);
  if (
    next &&
    isSameLoad(offered, next) &&
    withRoom.size === pooled.length &&
    isEveryNodeClearOfSteps(designIndex, capacityOnlyState)
  ) {
    return {
      served: capacityOnlyServed,
      ceilings: EMPTY_POOL_CEILINGS,
      sharedWaitTerms: EMPTY_CEILING_TERMS,
      stepWaits: EMPTY_POOL_CEILINGS,
      facts: capacityOnlyFacts,
      ceilingSearchRoots: startAt,
      hasCallerHeldAtFullNode: false,
      next,
    };
  }
  const {
    ceilings,
    sharedWaitTerms,
    served,
    ceilingSearchRoots,
    stepWaits,
    hasCallerHeldAtFullNode,
  } = solveCeilings(designIndex, entries, capacityOnlyState, capacityOnlyFacts, startAt);
  if (ceilings.size === 0 && stepWaits.size === 0) {
    return {
      served: capacityOnlyServed,
      ceilings,
      sharedWaitTerms,
      facts: capacityOnlyFacts,
      ceilingSearchRoots,
      stepWaits,
      hasCallerHeldAtFullNode,
    };
  }

  const ceilingState = { offered, served, ceilings, previous, stepWaits };
  const changedNodeIds = new Set([
    ...ceilings.keys(),
    ...designIndex.edges.filter((edge) => stepWaits.has(edge.id)).map((edge) => edge.from.nodeId),
  ]);

  return {
    served,
    ceilings,
    sharedWaitTerms,
    ceilingSearchRoots,
    stepWaits,
    hasCallerHeldAtFullNode,
    facts: designIndex.callersFirst
      ? resolveIterationFactsAfterChange(walked, ceilingState, requestClassIds, changedNodeIds)
      : resolveIterationFacts(designIndex, ceilingState, requestClassIds),
  };
}

/**
 * The loads this round was walked at are the loads the next round gets from it
 * when no pool binds, to `SAME_LOAD`. A search asks what a node's pool does at
 * the loads the next round gets, so the round's own walk answers for it only
 * where the two are the same loads.
 */
const isSameLoad = (
  offered: ReadonlyMap<string, RequestClassRates>,
  next: ReadonlyMap<string, RequestClassRates>,
): boolean =>
  [...next].every(([nodeId, nextRates]) => {
    const offeredRates = getRatesAt(nodeId, offered);
    const isNear = (rate: number, other: number): boolean =>
      Math.abs(rate - other) <= SAME_LOAD * Math.max(rate, other);

    return (
      [...nextRates].every(([requestClassId, rate]) =>
        isNear(rate, offeredRates.get(requestClassId) ?? 0),
      ) &&
      [...offeredRates].every(([requestClassId, rate]) =>
        isNear(rate, nextRates.get(requestClassId) ?? 0),
      )
    );
  });

/**
 * The pools that are faster than their node's capacity by `CERTAINTY_MARGIN`, read
 * from the round's own walk.
 */
const findPoolsWithRoom = (
  designIndex: DesignIndex,
  capacityOnlyState: CapacityOnlyState,
  pooled: readonly string[],
  holds: readonly number[],
): Set<string> =>
  new Set(
    pooled.filter((nodeId, index) => {
      const entry = designIndex.nodes.get(nodeId);
      const holdMs = holds[index] ?? 0;
      if (!entry || holdMs <= 0) return true;
      const threads =
        entry.resolved.concurrency *
        getScaledReplicas(
          entry.node,
          entry.resolved,
          sumConformingRpsAt(entry, nodeId, capacityOnlyState.offered),
        );

      return (
        (threads / (holdMs / 1000)) * (1 - CERTAINTY_MARGIN) >=
        sumRpsAt(nodeId, capacityOnlyState.served)
      );
    }),
  );

/**
 * No node stands within four times `STEP_MARGIN` of the load that fills its
 * queue. A queue that fills is a step in the hold of each node that waits on
 * it, and a ceiling on a step lies below the step by that margin, so a pool
 * with room in the round's own walk has no ceiling only where no step is near.
 */
const isEveryNodeClearOfSteps = (
  designIndex: DesignIndex,
  capacityOnlyState: CapacityOnlyState,
): boolean =>
  [...designIndex.nodes].every(([nodeId, entry]) => {
    const conformingHere = getConformingRates(entry, getRatesAt(nodeId, capacityOnlyState.offered));
    const conformingTotal = sumRps(conformingHere);
    const rate = getCapacityAt(entry, conformingTotal).effectiveRps;
    const load = getChargedRpsAt(
      entry,
      conformingHere,
      designIndex.writeRequestClassIds,
      conformingTotal,
    );

    return rate <= 0 || load >= rate || load <= rate * (1 - 4 * STEP_MARGIN);
  });

/**
 * The load one edge carries into its target for one request class: what its source
 * serves through it, times the attempts its target's failures cause.
 */
export const getEdgeAttemptedRps = (
  edge: Edge,
  requestClassId: string,
  sourceRate: number,
  designIndex: DesignIndex,
  facts: IterationFacts,
): number => {
  const base = getBaseRps(edge, requestClassId, sourceRate, designIndex);

  return base === 0 ? 0 : base * getEdgeAmplification(edge, requestClassId, facts);
};

const getBaseRps = (
  edge: Edge,
  requestClassId: string,
  sourceRate: number,
  designIndex: DesignIndex,
): number => {
  const sourceEntry = designIndex.nodes.get(edge.from.nodeId);

  return getEdgeBaseRps(
    edge,
    requestClassId,
    sourceRate,
    sourceEntry?.component,
    sourceEntry?.resolved,
    designIndex.writeRequestClassIds.has(requestClassId),
  );
};

/** The attempts one request on this edge becomes, from the failures of this round. */
const getEdgeAmplification = (
  edge: Edge,
  requestClassId: string,
  facts: IterationFacts,
): number => {
  const target99 = facts.latencyByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const target50 = facts.latencyP50ByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const targetErrorRate =
    facts.errorRateByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const failure = getEdgeErrorRate(
    edge,
    requestClassId,
    { p50Ms: target50, p99Ms: target99 },
    targetErrorRate,
  );

  return getAmplification(
    failure,
    getEdgeAttempts(edge, requestClassId),
    getEdgeRetryBudgetShare(edge, requestClassId),
  );
};

/** A component with a thread pool of its own, apart from a rate that comes from it. */
const hasThreadPool = (designIndex: DesignIndex, nodeId: string): boolean => {
  const resolved = designIndex.nodes.get(nodeId)?.resolved;

  return (
    resolved !== undefined &&
    resolved.concurrency > 0 &&
    resolved.replicaCapacityRps > 0 &&
    !resolved.isRateFromConcurrency
  );
};

/** What a node waits on, at any depth, each one after the callers it has in the set. */
const listWaitedOnNodeIds = (designIndex: DesignIndex, nodeId: string): string[] => {
  const postOrder: string[] = [];
  const visited = new Set([nodeId]);
  const visit = (callerId: string): void => {
    (designIndex.awaitedEdges.get(callerId) ?? []).forEach((edge) => {
      if (visited.has(edge.to.nodeId)) return;
      visited.add(edge.to.nodeId);
      visit(edge.to.nodeId);
      postOrder.push(edge.to.nodeId);
    });
  };
  visit(nodeId);

  return postOrder.reverse();
};

/**
 * The load each node is offered, carried down the graph in one pass: each node
 * serves its load under its rate and under its ceiling, and each node it calls
 * is offered what that sends. Nothing where the edges form a cycle.
 */
const getOfferedLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  ceilings: ReadonlyMap<string, number>,
  loadOf: (edge: Edge, requestClassId: string, sourceRate: number) => number,
): Map<string, RequestClassRates> | undefined => {
  const order = designIndex.callersFirst;
  if (!order) return undefined;

  const offered = new Map<string, RequestClassRates>();
  const served = new Map<string, RequestClassRates>();
  order.forEach((nodeId) => {
    const offeredHere = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      getRatesAt(edge.from.nodeId, served).forEach((rate, requestClassId) => {
        const load = loadOf(edge, requestClassId, rate);
        if (load !== 0) addRequestClassRate(offeredHere, requestClassId, load);
      });
    });
    offered.set(nodeId, offeredHere);

    const capacityOnlyServed = getThroughputAt(nodeId, designIndex, offeredHere);
    const capacityOnlyServedTotal = sumRps(capacityOnlyServed);
    const ceiling = ceilings.get(nodeId);
    served.set(
      nodeId,
      ceiling !== undefined && ceiling < capacityOnlyServedTotal
        ? scaleRates(capacityOnlyServed, ceiling / capacityOnlyServedTotal)
        : capacityOnlyServed,
    );
  });

  return offered;
};

/** The load each node is offered when every call is made once and no pool binds. */
export const getFirstAttemptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(designIndex, entries, EMPTY_POOL_CEILINGS, (edge, requestClassId, sourceRate) =>
    getBaseRps(edge, requestClassId, sourceRate, designIndex),
  );

/** The load each node is offered when every retried call spends all the attempts its budget allows. */
export const getAllAttemptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(
    designIndex,
    entries,
    EMPTY_POOL_CEILINGS,
    (edge, requestClassId, sourceRate) =>
      getBaseRps(edge, requestClassId, sourceRate, designIndex) *
      getAmplification(
        1,
        getEdgeAttempts(edge, requestClassId),
        getEdgeRetryBudgetShare(edge, requestClassId),
      ),
  );

/** The load each node is offered next, from the ceilings and the attempts a round found. */
export const getNextLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  ceilings: ReadonlyMap<string, number>,
  facts: IterationFacts,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(designIndex, entries, ceilings, (edge, requestClassId, sourceRate) =>
    getEdgeAttemptedRps(edge, requestClassId, sourceRate, designIndex, facts),
  );

interface CapacityOnlyState {
  offered: ReadonlyMap<string, RequestClassRates>;
  served: ReadonlyMap<string, RequestClassRates>;
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
}

interface PoolCeilingSolution {
  ceilings: Map<string, number>;
  /** The terms of each ceiling that the shared-wait pass set, which the settled walk does not see. */
  sharedWaitTerms: Map<string, CeilingTerms>;
  served: Map<string, RequestClassRates>;
  ceilingSearchRoots: Map<string, CeilingSearchRoot>;
  stepWaits: Map<string, number>;
  hasCallerHeldAtFullNode: boolean;
}

type PoolTrial = (throughputRps: number) => Point;

/**
 * Every ceiling of one round, callees first.
 *
 * A node's ceiling is the rate `s` at which its pool lets through exactly what
 * it serves: `s = threads ÷ hold(s)`, searched up to the most its rate allows.
 * Each rate the search tries is a trial walk, in which what the node waits on
 * is offered the load that `s` sends it, so the hold answers to `s` in the same
 * round. The ceiling is a fact about the node and what it waits on, not about
 * how much it is offered now, which is what lets a caller's trial cap a callee
 * it pushes past a ceiling the callee does not reach this round. It binds where
 * the node's capacity would let more through.
 */
function solveCeilings(
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  capacityOnlyState: CapacityOnlyState,
  capacityOnlyFacts: IterationFacts,
  startAt: ReadonlyMap<string, CeilingSearchRoot>,
): PoolCeilingSolution {
  const ceilings = new Map<string, number>();
  const sharedWaitTerms = new Map<string, CeilingTerms>();
  const stepWaits = new Map<string, number>();
  const callerIdsHeldAtFullNode = new Set<string>();
  const served = new Map(capacityOnlyState.served);
  const searches = new Map<string, PoolSearch>();
  const searching = new Set<string>();
  const multipliers = new Map<Edge, Map<string, number>>();
  const getCachedAmplification = (edge: Edge, requestClassId: string): number => {
    const byRequestClass = multipliers.get(edge) ?? new Map<string, number>();
    multipliers.set(edge, byRequestClass);
    const known = byRequestClass.get(requestClassId);
    if (known !== undefined) return known;
    const multiplier = getEdgeAmplification(edge, requestClassId, capacityOnlyFacts);
    byRequestClass.set(requestClassId, multiplier);
    return multiplier;
  };
  const cycling = designIndex.waitCycleNodeIds;
  const hasPoolToCheck = (nodeId: string): boolean =>
    hasThreadPool(designIndex, nodeId) &&
    !cycling.has(nodeId) &&
    sumRpsAt(nodeId, capacityOnlyState.offered) > 0;

  const settled = new Map<string, RequestClassRates>();
  const reached = new Map<string, RequestClassRates>();
  /**
   * What a node serves of the load its callers send. A node the pass has
   * settled serves it under its ceiling. A node it has not reached serves the
   * lower of what the round offers it and what its callers let through. Its own
   * ceiling is not asked, so a trial that reads this starts no search.
   *
   * A trial reads it for each caller outside the nodes it rebuilds, so a node
   * two callers share is loaded by what the other caller sends once the
   * ceilings above it bind. The loads of the round hold the ceilings of the
   * round before, and a node not reached has none of this round above it, so
   * the lower of the two is the load of the round once the loads settle.
   */
  function getThroughputUnderCallers(nodeId: string): RequestClassRates {
    const known = settled.get(nodeId) ?? reached.get(nodeId);
    if (known) return known;

    const offeredHere = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      getThroughputUnderCallers(edge.from.nodeId).forEach((rate, requestClassId) => {
        const base = getBaseRps(edge, requestClassId, rate, designIndex);
        if (base !== 0)
          addRequestClassRate(
            offeredHere,
            requestClassId,
            base * getCachedAmplification(edge, requestClassId),
          );
      });
    });
    const letThrough = getThroughputAt(nodeId, designIndex, offeredHere);
    const capacityOnlyRates = getRatesAt(nodeId, capacityOnlyState.served);
    // Two totals that differ only by rounding are one total: the round's own rates keep their mix.
    const servedUnderCallers =
      sumRps(letThrough) < sumRps(capacityOnlyRates) * (1 - SAME_RATE)
        ? letThrough
        : capacityOnlyRates;
    reached.set(nodeId, servedUnderCallers);

    return servedUnderCallers;
  }
  const servedInTrial: Pick<
    ReadonlyMap<string, RequestClassRates>,
    "get"
  > = designIndex.callersFirst ? { get: getThroughputUnderCallers } : served;

  const buildTrial = (nodeId: string): PoolTrial | undefined => {
    const entry = designIndex.nodes.get(nodeId);
    const offeredRates = getRatesAt(nodeId, capacityOnlyState.offered);
    const offeredTotal = sumRps(offeredRates);
    if (!entry || !hasThreadPool(designIndex, nodeId) || cycling.has(nodeId) || offeredTotal <= 0) {
      return undefined;
    }

    const threads =
      entry.resolved.concurrency *
      getScaledReplicas(
        entry.node,
        entry.resolved,
        sumConformingRpsAt(entry, nodeId, capacityOnlyState.offered),
      );
    const waits: { on?: string[] } = {};
    const getPoolExcessRps = (poolThreads: number, holdMs: number, rps: number): number =>
      (holdMs > 0 ? poolThreads / (holdMs / 1000) : Infinity) - rps;

    const isNearSwitch = (switches: readonly Switch[]): boolean =>
      switches.some(({ load, at }) => at > load && at * (1 - 2 * STEP_MARGIN) < load);

    return (throughputRps) => {
      if (designIndex.work) designIndex.work.trialCount += 1;
      waits.on ??= listWaitedOnNodeIds(designIndex, nodeId);
      const request = {
        served: servedInTrial,
        nodeId,
        nodeRates: scaleRates(offeredRates, throughputRps / offeredTotal),
        waitedOn: waits.on,
      };
      const open = buildTrialState(
        designIndex,
        entries,
        capacityOnlyState,
        getCachedAmplification,
        {
          ...request,
          ceilingBelow: getKnownPoolCeilingBelow,
        },
      );
      const [holdMs = 0, ...openHolds] = listEffectiveHoldingTimeMeanMs(designIndex, open, [
        nodeId,
        ...open.pending.map((callee) => callee.nodeId),
      ]);
      const excess = getPoolExcessRps(threads, holdMs, throughputRps);
      const hasTightCallee = open.pending.some(
        (callee, index) =>
          getPoolExcessRps(callee.threads, openHolds[index] ?? 0, callee.ask) <
          VERIFY_MARGIN * callee.ask,
      );
      /**
       * Each open callee keeps up where this node serves `STEP_MARGIN` more,
       * which loads each of them `STEP_MARGIN` above its ask: the rate a
       * search of its own tries first. One walk asks it of all of them.
       */
      const calleesKeepUpAbove = (): boolean => {
        const above = buildTrialState(
          designIndex,
          entries,
          capacityOnlyState,
          getCachedAmplification,
          {
            ...request,
            nodeRates: scaleRates(offeredRates, throughputRps / (1 - STEP_MARGIN) / offeredTotal),
            ceilingBelow: getKnownPoolCeilingBelow,
          },
        );
        if (isNearSwitch(above.switches)) return false;
        const holds = listEffectiveHoldingTimeMeanMs(
          designIndex,
          above,
          above.pending.map((callee) => callee.nodeId),
        );
        const aboveByNode = new Map(
          above.pending.map((callee, index) => [
            callee.nodeId,
            { ...callee, holdMs: holds[index] ?? 0 },
          ]),
        );

        return open.pending.every((callee) => {
          const here = aboveByNode.get(callee.nodeId);
          return (
            here !== undefined &&
            here.ask >= (callee.ask / (1 - STEP_MARGIN)) * (1 - SAME_RATE) &&
            getPoolExcessRps(here.threads, here.holdMs, here.ask) >= 0
          );
        });
      };
      const isOpenTrialEnough =
        open.pending.length === 0 ||
        (!isNearSwitch(open.switches) &&
          (!hasTightCallee || (excess >= 0 && calleesKeepUpAbove())));
      if (isOpenTrialEnough) {
        // A trial that keeps a callee up only on a replica its scaler adds inside the margin says
        // nothing about lower rates, so that callee keeps its own search.
        open.pending
          .filter((callee) => !callee.isJustScaledUp)
          .forEach((callee) => {
            const calleeSearch = getSearch(callee.nodeId);
            calleeSearch.clearTo = Math.max(calleeSearch.clearTo, callee.ask);
          });
      }
      if (isOpenTrialEnough || excess < 0)
        return { trialRps: throughputRps, excess, switches: open.switches };

      const exact = buildTrialState(
        designIndex,
        entries,
        capacityOnlyState,
        getCachedAmplification,
        {
          ...request,
          ceilingBelow: findPoolCeilingBelow,
        },
      );

      const [exactHoldMs = 0] = listEffectiveHoldingTimeMeanMs(designIndex, exact, [nodeId]);
      return {
        trialRps: throughputRps,
        excess: getPoolExcessRps(threads, exactHoldMs, throughputRps),
        switches: exact.switches,
      };
    };
  };

  const getSearch = (nodeId: string): PoolSearch => {
    const known = searches.get(nodeId);
    if (known) return known;
    const search: PoolSearch = { getTrial: buildTrial(nodeId), clearTo: 0 };
    searches.set(nodeId, search);
    return search;
  };

  /** The node's ceiling below `rps` where this round knows it, and `UNKNOWN` where no trial has asked. */
  const getKnownPoolCeilingBelow = (
    rps: number,
    nodeId: string,
  ): number | undefined | typeof UNKNOWN => {
    if (searching.has(nodeId)) return undefined;
    const search = getSearch(nodeId);
    if (!search.getTrial) return undefined;
    if (search.ceiling !== undefined) return search.ceiling < rps ? search.ceiling : undefined;
    if (rps <= search.clearTo * (1 + SAME_RATE)) return undefined;
    return ownsItsSubtree(nodeId) ? UNKNOWN : findPoolCeilingBelow(rps, nodeId);
  };

  const ownsSubtree = new Map<string, boolean>();
  /**
   * Every node this one waits on gets its load from this node and from those
   * nodes only. A trial of a caller then loads them as a trial of this node
   * does, so the caller's trial can stand in for a check of this node.
   */
  const ownsItsSubtree = (nodeId: string): boolean => {
    if (designIndex.subtreeOwnerNodeIds.has(nodeId)) return true;
    const known = ownsSubtree.get(nodeId);
    if (known !== undefined) return known;
    const waitedOn = listWaitedOnNodeIds(designIndex, nodeId);
    const inside = new Set([nodeId, ...waitedOn]);
    const isSubtreeOwner = waitedOn.every((calleeId) =>
      (designIndex.incomingEdges.get(calleeId) ?? []).every((edge) => inside.has(edge.from.nodeId)),
    );
    ownsSubtree.set(nodeId, isSubtreeOwner);
    return isSubtreeOwner;
  };

  /**
   * The node's ceiling where it lies below `rps`, else nothing. It tries the
   * pool near the root of the round before, or at a rate `STEP_MARGIN` above
   * the rate asked, and searches only where the pool falls short there. A
   * ceiling on a step backs off by that margin, so a pool that keeps up at the
   * rate asked can still have its ceiling below it.
   */
  function findPoolCeilingBelow(rps: number, nodeId: string): number | undefined {
    if (searching.has(nodeId)) return undefined;
    const search = getSearch(nodeId);
    const { getTrial } = search;
    if (!getTrial) return undefined;
    if (search.ceiling !== undefined) return search.ceiling < rps ? search.ceiling : undefined;
    if (rps <= search.clearTo * (1 + SAME_RATE)) return undefined;

    searching.add(nodeId);
    const bracket = findPoolCeilingBracket(
      getTrial,
      search,
      startAt.get(nodeId),
      rps / (1 - STEP_MARGIN),
    );
    if (!bracket && search.keepsUp) {
      search.clearTo = Math.max(search.clearTo, search.keepsUp.trialRps * (1 - STEP_MARGIN));
    }
    if (bracket) {
      const below = bracket.high
        ? findPoolCeilingPoint(getTrial, {
            low: bracket.low,
            high: bracket.high,
            weightLow: 1,
            weightHigh: 1,
            lastMoved: undefined,
            stalled: 0,
          })
        : bracket.low;
      const isOnStep = below.excess > STEP_MARGIN * below.trialRps;
      search.root = { rps: below.trialRps, isOnStep };
      const queueSwitches = (below.switches ?? getTrial(below.trialRps).switches ?? []).filter(
        ({ queueOf }) => queueOf !== undefined,
      );
      const filling = queueSwitches.filter(
        ({ load, at }) => load < at && load > at * (1 - 2 * STEP_MARGIN),
      );
      const queues =
        isOnStep && filling.length > 0
          ? filling
          : queueSwitches.filter(({ load, at }) => load >= at);
      const fullest = queues.reduce<Switch | undefined>(
        (most, each) => (most && most.load / most.at >= each.load / each.at ? most : each),
        undefined,
      );
      if (fullest?.queueOf !== undefined) search.stepNodeId = fullest.queueOf;
      search.ceiling = isOnStep ? below.trialRps * (1 - STEP_MARGIN) : below.trialRps;
    }
    searching.delete(nodeId);

    return search.ceiling !== undefined && search.ceiling < rps ? search.ceiling : undefined;
  }

  if (designIndex.callersFirst) {
    const asked = new Map<
      string,
      { capacityOnlyRates: RequestClassRates; servedUnderCallers: RequestClassRates }
    >();
    const setCeiling = (nodeId: string, ceiling: number | undefined): void => {
      const { capacityOnlyRates, servedUnderCallers } = asked.get(nodeId) ?? {
        capacityOnlyRates: new Map<string, number>(),
        servedUnderCallers: new Map<string, number>(),
      };
      if (ceiling === undefined) {
        ceilings.delete(nodeId);
        served.set(nodeId, capacityOnlyRates);
      } else {
        ceilings.set(nodeId, ceiling);
        served.set(nodeId, scaleRates(capacityOnlyRates, ceiling / sumRps(capacityOnlyRates)));
      }
      settled.set(
        nodeId,
        ceiling === undefined
          ? servedUnderCallers
          : scaleRates(servedUnderCallers, ceiling / sumRps(servedUnderCallers)),
      );
    };
    // A node is asked for its ceiling at the load its callers send where that
    // is less than the round offers it: a ceiling above the load it gets binds nothing.
    designIndex.callersFirst.forEach((nodeId) => {
      const capacityOnlyRates = getRatesAt(nodeId, capacityOnlyState.served);
      const servedUnderCallers = getThroughputUnderCallers(nodeId);
      asked.set(nodeId, { capacityOnlyRates, servedUnderCallers });
      const demandRps = Math.min(sumRps(capacityOnlyRates), sumRps(servedUnderCallers));
      setCeiling(nodeId, demandRps > 0 ? findPoolCeilingBelow(demandRps, nodeId) : undefined);
      reached.clear();
    });
    const getDemandRpsAt = (nodeId: string): number | undefined => {
      const known = asked.get(nodeId);
      return known && hasPoolToCheck(nodeId)
        ? Math.min(sumRps(known.capacityOnlyRates), sumRps(known.servedUnderCallers))
        : undefined;
    };
    findSharedWaits({
      designIndex,
      entries,
      steps: [...ceilings.keys()].flatMap((callerId) => {
        const stepNodeId = searches.get(callerId)?.stepNodeId;
        return stepNodeId === undefined ? [] : [{ callerId, stepNodeId }];
      }),
      settled,
      getDemandRpsAt,
      threadsAt: (nodeId) => {
        const entry = designIndex.nodes.get(nodeId);
        return entry
          ? entry.resolved.concurrency *
              getScaledReplicas(
                entry.node,
                entry.resolved,
                sumConformingRpsAt(entry, nodeId, capacityOnlyState.offered),
              )
          : 0;
      },
      getLoadOn: (edge, sourceRates) =>
        [...sourceRates].reduce(
          (sum, [requestClassId, rate]) =>
            sum +
            getBaseRps(edge, requestClassId, rate, designIndex) *
              getCachedAmplification(edge, requestClassId),
          0,
        ),
      walked: {
        offered: capacityOnlyState.offered,
        served,
        ceilings,
        previous: capacityOnlyState.previous,
      },
    }).forEach(({ rps, waitMs, edges, isNodeFull, terms }, nodeId) => {
      const isBound = rps < (getDemandRpsAt(nodeId) ?? 0) * (1 - SAME_RATE);
      if (isBound && isNodeFull) {
        callerIdsHeldAtFullNode.add(nodeId);
        if (designIndex.shouldKeepSearchCeilingAtFullNode) return;
      }
      setCeiling(nodeId, isBound ? rps : undefined);
      if (isBound) sharedWaitTerms.set(nodeId, terms);
      if (!isBound && waitMs > 0) edges.forEach((edge) => stepWaits.set(edge.id, waitMs));
    });
  } else {
    designIndex.calleesFirst.forEach((nodeId) => {
      const capacityOnlyRates = getRatesAt(nodeId, capacityOnlyState.served);
      const capacityOnlyServedTotal = sumRps(capacityOnlyRates);
      const ceiling =
        capacityOnlyServedTotal > 0
          ? findPoolCeilingBelow(capacityOnlyServedTotal, nodeId)
          : undefined;
      if (ceiling === undefined) return;

      ceilings.set(nodeId, ceiling);
      served.set(nodeId, scaleRates(capacityOnlyRates, ceiling / capacityOnlyServedTotal));
    });
  }

  const ceilingSearchRoots = new Map(
    [...searches].flatMap(([nodeId, search]): [string, CeilingSearchRoot][] =>
      search.root === undefined ? [] : [[nodeId, search.root]],
    ),
  );

  return {
    ceilings,
    sharedWaitTerms,
    served,
    ceilingSearchRoots,
    stepWaits,
    hasCallerHeldAtFullNode: callerIdsHeldAtFullNode.size > 0,
  };
}

/**
 * A map that answers from its own entries first and from `base` otherwise, so a
 * trial changes a few nodes without a copy of every node. Only `get` reads
 * through: the walk reads these maps one node at a time and never iterates them.
 */
class Overlay<Value> extends Map<string, Value> {
  constructor(
    private readonly base: Pick<ReadonlyMap<string, Value>, "get">,
    own: ReadonlyMap<string, Value> = new Map(),
  ) {
    super(own);
  }

  override get(key: string): Value | undefined {
    return super.get(key) ?? this.base.get(key);
  }
}

/** A ceiling that no trial of this round has asked for yet. */
const UNKNOWN = "unknown";

/** A node a trial left without a ceiling, the rate it is asked there, and its threads. */
interface OpenCallee {
  nodeId: string;
  ask: number;
  threads: number;
  /**
   * The callee's scaler added a replica within `STEP_MARGIN` below its load. A trial that asks
   * `STEP_MARGIN` above a rate then gives the callee threads that it does not have at that rate.
   */
  isJustScaledUp: boolean;
}

interface TrialRequest {
  served: Pick<ReadonlyMap<string, RequestClassRates>, "get">;
  ceilingBelow: (rps: number, nodeId: string) => number | undefined | typeof UNKNOWN;
  nodeId: string;
  nodeRates: RequestClassRates;
  waitedOn: readonly string[];
}

/**
 * The round as it would be if this node served `nodeRates`: each node it waits
 * on is offered what the next round would offer it, from what every caller
 * serves now, and serves it under its own rate and its own ceiling.
 */
const buildTrialState = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  capacityOnlyState: CapacityOnlyState,
  edgeMultiplier: (edge: Edge, requestClassId: string) => number,
  { served, ceilingBelow, nodeId, nodeRates, waitedOn }: TrialRequest,
) => {
  const trialServed = new Overlay(served).set(nodeId, nodeRates);
  const trialOffered = new Overlay(capacityOnlyState.offered);
  const trialCeilings = new Map<string, number>();
  const switches: Switch[] = [];
  const pending: OpenCallee[] = [];

  waitedOn.forEach((calleeId) => {
    const offeredHere = new Map(entries.get(calleeId) ?? []);
    (designIndex.incomingEdges.get(calleeId) ?? []).forEach((edge) => {
      getRatesAt(edge.from.nodeId, trialServed).forEach((rate, requestClassId) => {
        const base = getBaseRps(edge, requestClassId, rate, designIndex);
        if (base !== 0)
          addRequestClassRate(
            offeredHere,
            requestClassId,
            base * edgeMultiplier(edge, requestClassId),
          );
      });
    });
    trialOffered.set(calleeId, offeredHere);

    const capacityOnlyServedHere = getThroughputAt(calleeId, designIndex, offeredHere);
    const capacityOnlyServedTotal = sumRps(capacityOnlyServedHere);
    const answer = ceilingBelow(capacityOnlyServedTotal, calleeId);
    const ceiling = answer === UNKNOWN ? undefined : answer;
    const entry = designIndex.nodes.get(calleeId);
    const conformingHere = getConformingRates(entry, offeredHere);
    const conformingTotal = sumRps(conformingHere);
    if (answer === UNKNOWN && entry) {
      const replicas = getScaledReplicas(entry.node, entry.resolved, conformingTotal);
      pending.push({
        nodeId: calleeId,
        ask: capacityOnlyServedTotal,
        threads: entry.resolved.concurrency * replicas,
        isJustScaledUp:
          replicas !==
          getScaledReplicas(entry.node, entry.resolved, conformingTotal * (1 - STEP_MARGIN)),
      });
    }
    const rate = entry ? getCapacityAt(entry, conformingTotal).effectiveRps : 0;
    if (entry && rate > 0) {
      switches.push({
        load: getChargedRpsAt(
          entry,
          conformingHere,
          designIndex.writeRequestClassIds,
          conformingTotal,
        ),
        at: rate,
        queueOf: calleeId,
      });
    }
    switches.push({ load: capacityOnlyServedTotal, at: ceiling ?? Infinity });
    if (entry?.node.autoscale) {
      switches.push({
        load: conformingTotal,
        at: getNextScaleRps(entry.node, entry.resolved, conformingTotal),
      });
    }
    if (ceiling !== undefined) {
      trialServed.set(
        calleeId,
        scaleRates(capacityOnlyServedHere, ceiling / capacityOnlyServedTotal),
      );
      trialCeilings.set(calleeId, ceiling);
    } else {
      trialServed.set(calleeId, capacityOnlyServedHere);
    }
  });

  return {
    offered: trialOffered,
    served: trialServed,
    ceilings: trialCeilings,
    previous: capacityOnlyState.previous,
    isTrial: true,
    switches,
    pending,
  };
};
