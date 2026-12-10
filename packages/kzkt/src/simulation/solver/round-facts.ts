import { type ClosedNetwork, poolWaitMs } from "./closed-network";
import { type NodeRoundTerms, nodeRoundTerms } from "./round-terms";
import {
  computeEffectiveHoldingTimeMeanMs,
  computeHoldingTime,
  type CycleSeed,
  type Downstream,
  meanHoldMs,
  type RoundWalk,
  stepWaitOn,
  walkNode,
  type WalkResult,
} from "./walk";

import type { SegmentRates } from "./by-segment";
import type { DesignIndex } from "./design-index";
import type { ErrorBreakdown, LatencySplit } from "kzkt/simulation/output";

/**
 * The ways into one round's walk: the state a round is walked at, and what the
 * rest of the solver reads from it.
 */
/**
 * The load a round is walked at: what each node is offered and serves, which
 * thread pools bind, and last round's answer for a cycle to re-enter.
 */
export interface RoundState {
  offered: ReadonlyMap<string, SegmentRates>;
  served: ReadonlyMap<string, SegmentRates>;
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

const NO_STEP_WAITS: ReadonlyMap<string, number> = new Map();

const toRoundWalk = (designIndex: DesignIndex, state: RoundState): RoundWalk => ({
  designIndex,
  ...state,
  memo: new Map<string, WalkResult>(),
  nodeTerms: new Map<string, NodeRoundTerms>(),
  downstream: new Map<string, Downstream>(),
  poolWaits: new Map<string, number>(),
  poolWaitP99ByNode: new Map<string, number>(),
  stepWaits: state.stepWaits ?? NO_STEP_WAITS,
  isTrial: state.isTrial ?? false,
  fullPoolNodeIds: new Set<string>(),
});

/**
 * A node's effective holding time, in a round the caller describes — the
 * reading the ceiling search asks for each rate it tries.
 */
export const meanHoldIn = (designIndex: DesignIndex, state: RoundState, nodeId: string): number => {
  const round = toRoundWalk(designIndex, state);
  return computeEffectiveHoldingTimeMeanMs(round, nodeId, nodeRoundTerms(round, nodeId));
};

/** The wait in a node's full queue, its drain time and the wait for a free thread, in a round the caller describes. */
export const fullQueueWaitMsIn = (
  designIndex: DesignIndex,
  state: RoundState,
  nodeId: string,
): number => {
  const round = toRoundWalk(designIndex, state);
  const terms = nodeRoundTerms(round, nodeId);
  return (
    terms.drainMs +
    poolWaitMs(terms.threadCount, terms.serviceRps, meanHoldMs(round, nodeId, terms))
  );
};

/** The closed network of each of these nodes' pools in one round, all read from one walk. */
export const buildClosedNetworks = (
  designIndex: DesignIndex,
  state: RoundState,
  nodeIds: readonly string[],
): (ClosedNetwork | undefined)[] => {
  const round = toRoundWalk(designIndex, state);
  return nodeIds.map(
    (nodeId) => computeHoldingTime(round, nodeId, nodeRoundTerms(round, nodeId)).network,
  );
};

/** The effective holding time of each of these nodes in one round, all read from one walk. */
export const meanHolds = (
  designIndex: DesignIndex,
  state: RoundState,
  nodeIds: readonly string[],
): number[] => {
  const round = toRoundWalk(designIndex, state);
  return nodeIds.map((nodeId) =>
    computeEffectiveHoldingTimeMeanMs(round, nodeId, nodeRoundTerms(round, nodeId)),
  );
};

/** What a request in a full node holds a thread for: its mean hold, and the wait for a thread. */
export interface CeilingTerms {
  threadCount: number;
  meanHoldMs: number;
  poolWaitMs: number;
}

/** The terms of each of these nodes' ceilings in one round, all read from one walk. */
export const ceilingTerms = (
  designIndex: DesignIndex,
  state: RoundState,
  nodeIds: readonly string[],
): Map<string, CeilingTerms> => {
  const round = toRoundWalk(designIndex, state);

  return new Map(
    nodeIds.map((nodeId) => {
      const terms = nodeRoundTerms(round, nodeId);
      const meanHold = meanHoldMs(round, nodeId, terms);
      return [
        nodeId,
        {
          threadCount: terms.threadCount,
          meanHoldMs: meanHold,
          poolWaitMs: poolWaitMs(terms.threadCount, terms.serviceRps, meanHold),
        },
      ];
    }),
  );
};

/** `RoundState.stepWaits` as a round at this state reads them. */
export const stepWaitsIn = (designIndex: DesignIndex, state: RoundState): Map<string, number> => {
  const round = toRoundWalk(designIndex, state);
  return new Map(
    designIndex.edges.flatMap((edge): [string, number][] => {
      const waitMs = stepWaitOn(round, edge);
      return waitMs > 0 ? [[edge.id, waitMs]] : [];
    }),
  );
};

export interface RoundFacts {
  latencyByNodeSegment: Map<string, Map<string, number>>;
  /**
   * Per node per segment, so the split shown beside a node's `latencyMs`
   * comes from the SAME segment that produced it. Collapsing to the worst
   * segment here instead would let one segment's total carry another's
   * attribution.
   */
  latencySplitByNodeSegment: Map<string, Map<string, LatencySplit>>;
  /** The same walk on the registry's stated p50 — see `WalkResult`. */
  latencyP50ByNodeSegment: Map<string, Map<string, number>>;
  failureByNodeSegment: Map<string, Map<string, number>>;
  /** Per node per segment, same reasoning as `latencySplitByNodeSegment`. */
  failureBreakdownByNodeSegment: Map<string, Map<string, ErrorBreakdown>>;
  /**
   * Nodes whose walk, this round, re-entered a node already on the stack — the
   * signature of a genuine synchronous cycle.
   *
   * A fact about the TOPOLOGY, not a defect in the answer. It used to be both:
   * the guard truncated, so these numbers were a floor. They iterate now, and
   * what this set drives is the question that replaces the old caveat — whether
   * the iteration actually settled. `Settled.unsettledCycleNodeIds` is that
   * answer.
   */
  cycleNodeIds: readonly string[];
  /** The nodes with no ceiling whose pool is at its limit in this round. */
  fullPoolNodeIds: readonly string[];
  /**
   * What the NEXT round's re-entries read: the downstream half of each node's
   * answer, per segment.
   *
   * Recorded for every node rather than only for those on a cycle, because a
   * re-entry lands on whichever node the stack came back to and that set is not
   * known until the walk runs.
   */
  cycleSeeds: Map<string, Map<string, CycleSeed>>;
}

/** Writes into a node→segment→value table, creating the inner map on first use. */
const record = <T>(
  table: Map<string, Map<string, T>>,
  nodeId: string,
  segmentId: string,
  value: T,
): void => {
  const forNode = table.get(nodeId) ?? new Map<string, T>();
  forNode.set(segmentId, value);
  table.set(nodeId, forNode);
};

/** Every node, every segment, walked once — the derived facts one round produces. */
export function resolveRoundFacts(
  designIndex: DesignIndex,
  state: RoundState,
  segmentIds: readonly string[],
): RoundFacts {
  return roundFacts(toRoundWalk(designIndex, state), segmentIds);
}

/** The facts of one round, and the mean hold of each of `nodeIds` read from the same walk. */
export function resolveRoundFactsAndHolds(
  designIndex: DesignIndex,
  state: RoundState,
  segmentIds: readonly string[],
  nodeIds: readonly string[],
): { facts: RoundFacts; holds: number[]; walked: RoundWalk } {
  const round = toRoundWalk(designIndex, state);
  const facts = roundFacts(round, segmentIds);

  return {
    facts,
    holds: nodeIds.map((nodeId) => meanHoldMs(round, nodeId, nodeRoundTerms(round, nodeId))),
    walked: round,
  };
}

/**
 * The facts of a round that differs from a walked one at `changedNodeIds` only,
 * in what those nodes serve and in their ceilings.
 *
 * A node's answer reads its own load and the answers of the nodes it waits on,
 * so the change reaches each changed node and each node that waits on one, and
 * no other. Each other node keeps the answer of the walked round. Only for a
 * design with no cycle: a node on a cycle also reads the round before.
 */
export function resolveRoundFactsAfterChange(
  walked: RoundWalk,
  state: RoundState,
  segmentIds: readonly string[],
  changedNodeIds: ReadonlySet<string>,
): RoundFacts {
  const { designIndex } = walked;
  const round = toRoundWalk(designIndex, state);
  const reached = new Set<string>();
  designIndex.calleesFirst.forEach((nodeId) => {
    const isReached =
      changedNodeIds.has(nodeId) ||
      (designIndex.waitEligibleEdges.get(nodeId) ?? []).some((edge) => reached.has(edge.to.node));
    if (isReached) {
      reached.add(nodeId);
      return;
    }

    const terms = walked.nodeTerms.get(nodeId);
    if (terms) round.nodeTerms.set(nodeId, terms);
    const poolWait = walked.poolWaits.get(nodeId);
    if (poolWait !== undefined) round.poolWaits.set(nodeId, poolWait);
    const poolWaitP99Ms = walked.poolWaitP99ByNode.get(nodeId);
    if (poolWaitP99Ms !== undefined) round.poolWaitP99ByNode.set(nodeId, poolWaitP99Ms);
    if (walked.fullPoolNodeIds.has(nodeId)) round.fullPoolNodeIds.add(nodeId);
    segmentIds.forEach((segmentId) => {
      const memoKey = `${nodeId} ${segmentId}`;
      const result = walked.memo.get(memoKey);
      if (result) round.memo.set(memoKey, result);
      const downstream = walked.downstream.get(memoKey);
      if (downstream) round.downstream.set(memoKey, downstream);
    });
  });

  return roundFacts(round, segmentIds);
}

function roundFacts(round: RoundWalk, segmentIds: readonly string[]): RoundFacts {
  const { designIndex } = round;
  const latencyByNodeSegment = new Map<string, Map<string, number>>();
  const latencySplitByNodeSegment = new Map<string, Map<string, LatencySplit>>();
  const latencyP50ByNodeSegment = new Map<string, Map<string, number>>();
  const failureByNodeSegment = new Map<string, Map<string, number>>();
  const failureBreakdownByNodeSegment = new Map<string, Map<string, ErrorBreakdown>>();
  const cycleNodeIds = new Set<string>();
  const cycleSeeds = new Map<string, Map<string, CycleSeed>>();

  designIndex.nodes.forEach((_entry, nodeId) => {
    segmentIds.forEach((segmentId) => {
      const result = walkNode(round, nodeId, segmentId, new Set());
      if (result.enteredCycle) cycleNodeIds.add(nodeId);

      record(latencyByNodeSegment, nodeId, segmentId, result.latencyMs);
      record(latencySplitByNodeSegment, nodeId, segmentId, result.breakdown);
      record(latencyP50ByNodeSegment, nodeId, segmentId, result.latencyP50Ms);
      record(failureByNodeSegment, nodeId, segmentId, result.failureRate);
      record(failureBreakdownByNodeSegment, nodeId, segmentId, result.failureBreakdown);
      record(cycleSeeds, nodeId, segmentId, {
        downstreamP99Ms: result.breakdown.downstreamMs,
        downstreamP50Ms: result.downstreamP50Ms,
        inheritedFailureRate: result.failureBreakdown.inheritedRate,
        breakerRejectedRate: result.failureBreakdown.breakerRejectedRate,
      });
    });
  });

  return {
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
    cycleNodeIds: [...cycleNodeIds],
    fullPoolNodeIds: [...round.fullPoolNodeIds],
    cycleSeeds,
  };
}
