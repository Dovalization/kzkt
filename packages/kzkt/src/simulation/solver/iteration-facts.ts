import { type ClosedNetwork, getPoolWaitMeanMs } from "./closed-network";
import { getNodeIterationTerms, type NodeIterationTerms } from "./iteration-terms";
import {
  type CycleSeed,
  type Downstream,
  getEffectiveHoldingTimeMeanMs,
  getHoldingTime,
  getHoldingTimeMeanMs,
  getHoldingTimeSplit,
  getStepWaitMs,
  type IterationWalk,
  walkNode,
  type WalkResult,
} from "./walk";

import type { RequestClassRates } from "./by-request-class";
import type { DesignIndex } from "./design-index";
import type { ErrorBreakdown, LatencySplit } from "kzkt/simulation/output";

/**
 * The ways into one iteration's walk: the state a iteration is walked at, and what the
 * rest of the solver reads from it.
 */
/**
 * The load a iteration is walked at: what each node is offered and serves, which
 * thread pools bind, and last iteration's answer for a cycle to re-enter.
 */
export interface IterationState {
  offered: ReadonlyMap<string, RequestClassRates>;
  served: ReadonlyMap<string, RequestClassRates>;
  ceilings: ReadonlyMap<string, number>;
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
  /**
   * The wait for each call, by edge, into a callee another caller's pool holds
   * at its step, where this caller's pool has room for it. The walk below the
   * step does not see it, and a full caller reads it from its own pool instead.
   */
  stepWaits?: ReadonlyMap<string, number>;
  /**
   * A rate that a ceiling search tries. A node it leaves with no ceiling reads
   * its pool as not full there, and the search then checks that node.
   */
  isTrial?: boolean;
}

const EMPTY_STEP_WAITS: ReadonlyMap<string, number> = new Map();

const toIterationWalk = (designIndex: DesignIndex, state: IterationState): IterationWalk => ({
  designIndex,
  ...state,
  memo: new Map<string, WalkResult>(),
  nodeTerms: new Map<string, NodeIterationTerms>(),
  downstream: new Map<string, Downstream>(),
  poolWaits: new Map<string, number>(),
  poolWaitP99ByNode: new Map<string, number>(),
  stepWaits: state.stepWaits ?? EMPTY_STEP_WAITS,
  isTrial: state.isTrial ?? false,
  fullPoolNodeIds: new Set<string>(),
});

/** The wait in a node's full queue, its drain time and the wait for a free thread, in a iteration the caller describes. */
export const getFullQueueWaitMeanMs = (
  designIndex: DesignIndex,
  state: IterationState,
  nodeId: string,
): number => {
  const iteration = toIterationWalk(designIndex, state);
  const terms = getNodeIterationTerms(iteration, nodeId);
  return (
    terms.drainMs +
    getPoolWaitMeanMs(
      terms.threads,
      terms.serviceRps,
      getHoldingTimeMeanMs(iteration, nodeId, terms),
    )
  );
};

/** The closed network of each of these nodes' pools in one iteration, all read from one walk. */
export const buildClosedNetworks = (
  designIndex: DesignIndex,
  state: IterationState,
  nodeIds: readonly string[],
): (ClosedNetwork | undefined)[] => {
  const iteration = toIterationWalk(designIndex, state);
  return nodeIds.map(
    (nodeId) => getHoldingTime(iteration, nodeId, getNodeIterationTerms(iteration, nodeId)).network,
  );
};

/** The effective holding time of each of these nodes in one iteration, all read from one walk. */
export const listEffectiveHoldingTimeMeanMs = (
  designIndex: DesignIndex,
  state: IterationState,
  nodeIds: readonly string[],
): number[] => {
  const iteration = toIterationWalk(designIndex, state);
  return nodeIds.map((nodeId) =>
    getEffectiveHoldingTimeMeanMs(iteration, nodeId, getNodeIterationTerms(iteration, nodeId)),
  );
};

/** What a request in a full node holds a thread for: its holding time in two parts, and the wait for a thread. */
export interface CeilingTerms {
  threads: number;
  holdingTimeMeanMs: number;
  ownWorkMs: number;
  callWaitMs: number;
  poolWaitMeanMs: number;
}

/** The terms of each of these nodes' ceilings in one iteration, all read from one walk. */
export const getPoolCeilingTerms = (
  designIndex: DesignIndex,
  state: IterationState,
  nodeIds: readonly string[],
): Map<string, CeilingTerms> => {
  const iteration = toIterationWalk(designIndex, state);

  return new Map(
    nodeIds.map((nodeId) => {
      const terms = getNodeIterationTerms(iteration, nodeId);
      const { holdingTimeMeanMs, ownWorkMs, callWaitMs } = getHoldingTimeSplit(
        iteration,
        nodeId,
        terms,
      );
      return [
        nodeId,
        {
          threads: terms.threads,
          holdingTimeMeanMs,
          ownWorkMs,
          callWaitMs,
          poolWaitMeanMs: getPoolWaitMeanMs(terms.threads, terms.serviceRps, holdingTimeMeanMs),
        },
      ];
    }),
  );
};

/** `IterationState.stepWaits` as a iteration at this state reads them. */
export const getStepWaitMsByEdge = (
  designIndex: DesignIndex,
  state: IterationState,
): Map<string, number> => {
  const iteration = toIterationWalk(designIndex, state);
  return new Map(
    designIndex.edges.flatMap((edge): [string, number][] => {
      const waitMs = getStepWaitMs(iteration, edge);
      return waitMs > 0 ? [[edge.id, waitMs]] : [];
    }),
  );
};

export interface IterationFacts {
  latencyByNodeRequestClass: Map<string, Map<string, number>>;
  /**
   * Per node per request class, so the split shown beside a node's `latencyMs`
   * comes from the SAME request class that produced it. Collapsing to the worst
   * request class here instead would let one request class's total carry another's
   * attribution.
   */
  latencySplitByNodeRequestClass: Map<string, Map<string, LatencySplit>>;
  /** The same walk on the registry's stated p50 — see `WalkResult`. */
  latencyP50ByNodeRequestClass: Map<string, Map<string, number>>;
  errorRateByNodeRequestClass: Map<string, Map<string, number>>;
  /** Per node per request class, same reasoning as `latencySplitByNodeRequestClass`. */
  failureBreakdownByNodeRequestClass: Map<string, Map<string, ErrorBreakdown>>;
  /**
   * Nodes whose walk, this iteration, re-entered a node already on the stack — the
   * signature of a genuine synchronous cycle.
   *
   * A fact about the TOPOLOGY, not a defect in the answer. It used to be both:
   * the guard truncated, so these numbers were a floor. They iterate now, and
   * what this set drives is the question that replaces the old caveat — whether
   * the iteration actually settled. `LastIteration.unsettledCycleNodeIds` is that
   * answer.
   */
  cycleNodeIds: readonly string[];
  /** The nodes with no ceiling whose pool is at its limit in this iteration. */
  fullPoolNodeIds: readonly string[];
  /**
   * What the NEXT iteration's re-entries read: the downstream half of each node's
   * answer, per request class.
   *
   * Recorded for every node rather than only for those on a cycle, because a
   * re-entry lands on whichever node the stack came back to and that set is not
   * known until the walk runs.
   */
  cycleSeeds: Map<string, Map<string, CycleSeed>>;
}

/** Writes into a node→request class→value table, creating the inner map on first use. */
const record = <T>(
  table: Map<string, Map<string, T>>,
  nodeId: string,
  requestClassId: string,
  value: T,
): void => {
  const forNode = table.get(nodeId) ?? new Map<string, T>();
  forNode.set(requestClassId, value);
  table.set(nodeId, forNode);
};

/** Every node, every request class, walked once — the derived facts one iteration produces. */
export function resolveIterationFacts(
  designIndex: DesignIndex,
  state: IterationState,
  requestClassIds: readonly string[],
): IterationFacts {
  return buildIterationFacts(toIterationWalk(designIndex, state), requestClassIds);
}

export interface IterationFactsAndHolds {
  facts: IterationFacts;
  holds: number[];
  walked: IterationWalk;
}

/** The facts of one iteration, and the mean hold of each of `nodeIds` read from the same walk. */
export function resolveIterationFactsAndHolds(
  designIndex: DesignIndex,
  state: IterationState,
  requestClassIds: readonly string[],
  nodeIds: readonly string[],
): IterationFactsAndHolds {
  const iteration = toIterationWalk(designIndex, state);
  const facts = buildIterationFacts(iteration, requestClassIds);

  return {
    facts,
    holds: nodeIds.map((nodeId) =>
      getHoldingTimeMeanMs(iteration, nodeId, getNodeIterationTerms(iteration, nodeId)),
    ),
    walked: iteration,
  };
}

/**
 * The facts of a iteration that differs from a walked one at `changedNodeIds` only,
 * in what those nodes serve and in their ceilings.
 *
 * A node's answer reads its own load and the answers of the nodes it waits on,
 * so the change reaches each changed node and each node that waits on one, and
 * no other. Each other node keeps the answer of the walked iteration. Only for a
 * design with no cycle: a node on a cycle also reads the iteration before.
 */
export function resolveIterationFactsAfterChange(
  walked: IterationWalk,
  state: IterationState,
  requestClassIds: readonly string[],
  changedNodeIds: ReadonlySet<string>,
): IterationFacts {
  const { designIndex } = walked;
  const iteration = toIterationWalk(designIndex, state);
  const reached = new Set<string>();
  designIndex.calleesFirst.forEach((nodeId) => {
    const isReached =
      changedNodeIds.has(nodeId) ||
      (designIndex.awaitedEdges.get(nodeId) ?? []).some((edge) => reached.has(edge.to.nodeId));
    if (isReached) {
      reached.add(nodeId);
      return;
    }

    const terms = walked.nodeTerms.get(nodeId);
    if (terms) iteration.nodeTerms.set(nodeId, terms);
    const poolWait = walked.poolWaits.get(nodeId);
    if (poolWait !== undefined) iteration.poolWaits.set(nodeId, poolWait);
    const poolWaitP99Ms = walked.poolWaitP99ByNode.get(nodeId);
    if (poolWaitP99Ms !== undefined) iteration.poolWaitP99ByNode.set(nodeId, poolWaitP99Ms);
    if (walked.fullPoolNodeIds.has(nodeId)) iteration.fullPoolNodeIds.add(nodeId);
    requestClassIds.forEach((requestClassId) => {
      const memoKey = `${nodeId} ${requestClassId}`;
      const result = walked.memo.get(memoKey);
      if (result) iteration.memo.set(memoKey, result);
      const downstream = walked.downstream.get(memoKey);
      if (downstream) iteration.downstream.set(memoKey, downstream);
    });
  });

  return buildIterationFacts(iteration, requestClassIds);
}

function buildIterationFacts(
  iteration: IterationWalk,
  requestClassIds: readonly string[],
): IterationFacts {
  const { designIndex } = iteration;
  const latencyByNodeRequestClass = new Map<string, Map<string, number>>();
  const latencySplitByNodeRequestClass = new Map<string, Map<string, LatencySplit>>();
  const latencyP50ByNodeRequestClass = new Map<string, Map<string, number>>();
  const errorRateByNodeRequestClass = new Map<string, Map<string, number>>();
  const failureBreakdownByNodeRequestClass = new Map<string, Map<string, ErrorBreakdown>>();
  const cycleNodeIds = new Set<string>();
  const cycleSeeds = new Map<string, Map<string, CycleSeed>>();

  designIndex.nodes.forEach((_entry, nodeId) => {
    requestClassIds.forEach((requestClassId) => {
      const result = walkNode(iteration, nodeId, requestClassId, new Set());
      if (result.enteredCycle) cycleNodeIds.add(nodeId);

      record(latencyByNodeRequestClass, nodeId, requestClassId, result.latencyMs);
      record(latencySplitByNodeRequestClass, nodeId, requestClassId, result.breakdown);
      record(latencyP50ByNodeRequestClass, nodeId, requestClassId, result.latencyP50Ms);
      record(errorRateByNodeRequestClass, nodeId, requestClassId, result.failureRate);
      record(failureBreakdownByNodeRequestClass, nodeId, requestClassId, result.failureBreakdown);
      record(cycleSeeds, nodeId, requestClassId, {
        callWaitP99Ms: result.breakdown.callWaitMs,
        callWaitP50Ms: result.callWaitP50Ms,
        inheritedErrorRate: result.failureBreakdown.inheritedErrorRate,
        breakerRejectedRate: result.failureBreakdown.breakerRejectedRate,
      });
    });
  });

  return {
    latencyByNodeRequestClass,
    latencySplitByNodeRequestClass,
    latencyP50ByNodeRequestClass,
    errorRateByNodeRequestClass,
    failureBreakdownByNodeRequestClass,
    cycleNodeIds: [...cycleNodeIds],
    fullPoolNodeIds: [...iteration.fullPoolNodeIds],
    cycleSeeds,
  };
}
