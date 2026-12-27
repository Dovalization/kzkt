import {
  getRatesAt,
  getRequestClassValueOr,
  type RequestClassRates,
  sumRpsAt,
} from "./by-request-class";
import {
  type ClosedNetwork,
  getCachedPoolWait,
  getClosedNetworkRps,
  getPoolWaitMeanMs,
} from "./closed-network";
import { log } from "./correctly-rounded";
import { canCeilingBind } from "./design-index";
import {
  attenuateResidual,
  combineErrorRates,
  getBreakerOpenShare,
  getEdgeAttempts,
  getEdgeErrorRate,
  getEdgeReach,
  getEdgeRetryBudgetShare,
  getEdgeWaitMsByQuantile,
  getFanoutErrorRate,
  getForwardedShare,
  getResidualErrorRate,
} from "./edge";
import {
  getNodeErrorRateFor,
  getNodeIterationTerms,
  getShedRateFor,
  type NodeIterationTerms,
} from "./iteration-terms";
import { getCachedMean, type Means, toMean, TRACKS } from "./lognormal";
import { getContendedShareOfMean, getNodeLatencyMs, type ServiceTimeMs } from "./node";

import type { DesignIndex, DesignIndexEntry } from "./design-index";
import type { Edge } from "kzkt/design/design";
import type { ErrorBreakdown, LatencySplit } from "kzkt/simulation/output";

export interface WalkResult {
  latencyMs: number;
  /**
   * Where `latencyMs` went, and it SUMS to `latencyMs` by construction rather
   * than by a reconciliation step — every term is one of the two already on the
   * line that computes it.
   */
  breakdown: LatencySplit;
  latencyP50Ms: number;
  /**
   * The p50's downstream half, alone.
   *
   * `breakdown` splits the p99 and there is no p50 split — the card shows one
   * attribution — but `CycleSeed` needs both tracks' downstream terms, so the
   * one the split does not carry is carried here.
   */
  callWaitP50Ms: number;
  errorRate: number;
  errorBreakdown: ErrorBreakdown;
  enteredCycle: boolean;
}

export interface CycleSeed {
  callWaitP99Ms: number;
  callWaitP50Ms: number;
  inheritedErrorRate: number;
  breakerRejectedRate: number;
}

export interface IterationWalk {
  designIndex: DesignIndex;
  offered: ReadonlyMap<string, RequestClassRates>;
  served: ReadonlyMap<string, RequestClassRates>;
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
  /**
   * The nodes whose thread pool binds this round, at the rate it lets through.
   * A node absent from it is held by its rate or by nothing.
   */
  ceilings: ReadonlyMap<string, number>;
  memo: Map<string, WalkResult>;
  nodeTerms: Map<string, NodeIterationTerms>;
  downstream: Map<string, Downstream>;
  /** The wait in a full node for a thread beyond the mean hold, once per node. */
  poolWaits: Map<string, number>;
  /** The p99 of the pool wait in a node below its limit, once per node. */
  poolWaitP99ByNode: Map<string, number>;
  /** `getFullServiceRps` of each full node, found once for the iteration. */
  fullServiceRpsByNode: Map<string, number>;
  stepWaits: ReadonlyMap<string, number>;
  isTrial: boolean;
  /** The nodes with no ceiling whose pool is at its limit, which read the wait of a full queue. */
  fullPoolNodeIds: Set<string>;
}

interface WalkedChild {
  edge: Edge;
  reach: number;
  result: WalkResult;
  edgeErrorRate: number;
}

/** An awaited call of a node: the share of the requests that make it, and its wait at each track. */
export interface HoldCall {
  edge: Edge;
  requestShare: number;
  waitP50Ms: number;
  waitP99Ms: number;
}

export interface Downstream {
  children: readonly WalkedChild[];
  callWaitP99Ms: number;
  callWaitP50Ms: number;
  /** Present where fewer than all of the requests make one of the calls: MODEL §1.7. */
  holdCalls?: readonly HoldCall[];
  /** The call that sets the p99 wait, and the two waits with that call left out. */
  slowest?: { edge: Edge; othersMs: number; othersP50Ms: number };
  enteredCycle: boolean;
}

/** The call's step wait, where the walk does not already see its target's queue full. */
export const getStepWaitMs = (round: IterationWalk, edge: Edge): number => {
  const waitMs = round.stepWaits.get(edge.id);
  return waitMs === undefined || getNodeIterationTerms(round, edge.to.nodeId).isFull ? 0 : waitMs;
};

const withStepWait = (result: WalkResult, stepWaitMs: number): WalkResult =>
  stepWaitMs > 0
    ? {
        ...result,
        latencyMs: result.latencyMs + stepWaitMs,
        latencyP50Ms: result.latencyP50Ms + stepWaitMs,
      }
    : result;

interface EdgeWait {
  edge: Edge;
  waitMs: number;
}

function walkDownstream(
  round: IterationWalk,
  nodeId: string,
  requestClassId: string,
  seen: ReadonlySet<string>,
): Downstream {
  const memoKey = `${nodeId} ${requestClassId}`;
  const cached = round.downstream.get(memoKey);
  if (cached) return cached;

  const { designIndex } = round;
  const entry = designIndex.nodes.get(nodeId);

  // Each child's edge failure rate is computed once, up front, because both
  // halves of this node's answer need it: the wait, because it decides how many
  // attempts actually happen, and the residual, because it is what survives
  // them. Deriving it twice would let latency and failure disagree about how
  // often the same call failed.
  const children = (designIndex.awaitedEdges.get(nodeId) ?? []).map((edge) => {
    const result = withStepWait(
      walkNode(round, edge.to.nodeId, requestClassId, seen),
      getStepWaitMs(round, edge),
    );
    return {
      edge,
      reach: getEdgeReach(
        edge,
        requestClassId,
        entry?.component,
        entry?.resolved,
        designIndex.writeRequestClassIds.has(requestClassId),
      ),
      result,
      edgeErrorRate: getEdgeErrorRate(
        edge,
        requestClassId,
        { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
        result.errorRate,
      ),
    };
  });

  // Fitted once per child and read at both tracks — the mixture a retried call
  // inverts depends on the edge and its target, not on the level.
  const isWrite = designIndex.writeRequestClassIds.has(requestClassId);
  const isForwardingEachRequest =
    getForwardedShare(entry?.component, entry?.resolved, isWrite) === 1;
  const fitted = children
    .filter(({ reach }) => reach > (isForwardingEachRequest ? 0 : 1 - TRACKS.p99))
    .map(({ edge, reach, result, edgeErrorRate }) => {
      const waitMs = getEdgeWaitMsByQuantile(
        edge,
        requestClassId,
        {
          target: { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
          errorRate: edgeErrorRate,
          parallelCalls: getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
        },
        designIndex,
      );
      const waitP99Ms = waitMs(TRACKS.p99);
      return { edge, reach, waitP50Ms: waitMs(TRACKS.p50), waitP99Ms };
    });

  const p99Waits: EdgeWait[] = fitted
    .filter(({ reach }) => reach > 1 - TRACKS.p99)
    .map(({ edge, waitP99Ms }) => ({ edge, waitMs: waitP99Ms }));
  const p50Waits: EdgeWait[] = fitted
    .filter(({ reach }) => reach > 1 - TRACKS.p50)
    .map(({ edge, waitP50Ms }) => ({ edge, waitMs: waitP50Ms }));
  const holdCalls: HoldCall[] = isForwardingEachRequest
    ? fitted.map(({ edge, reach, waitP50Ms, waitP99Ms }) => ({
        edge,
        requestShare: reach,
        waitP50Ms,
        waitP99Ms,
      }))
    : [];
  const getLongestWaitMs = (
    track: readonly { edge: Edge; waitMs: number }[],
    without?: Edge,
  ): number =>
    Math.max(0, ...track.filter(({ edge }) => edge !== without).map(({ waitMs }) => waitMs));
  const slowestEdge = p99Waits.reduce<{ edge: Edge; waitMs: number } | undefined>(
    (most, each) => (most && most.waitMs >= each.waitMs ? most : each),
    undefined,
  )?.edge;

  const downstream: Downstream = {
    children,
    callWaitP99Ms: getLongestWaitMs(p99Waits),
    callWaitP50Ms: getLongestWaitMs(p50Waits),
    ...(holdCalls.some(({ requestShare }) => requestShare < 1) && { holdCalls }),
    ...(slowestEdge && {
      slowest: {
        edge: slowestEdge,
        othersMs: getLongestWaitMs(p99Waits, slowestEdge),
        othersP50Ms: getLongestWaitMs(p50Waits, slowestEdge),
      },
    }),
    enteredCycle: children.some(({ result }) => result.enteredCycle),
  };
  if (!downstream.enteredCycle || !designIndex.waitCycleNodeIds.has(nodeId)) {
    round.downstream.set(memoKey, downstream);
  }

  return downstream;
}

/** The service time of one request class: the node's own, unless a write costs more. */
const getServiceTimeMs = (
  designIndex: DesignIndex,
  entry: DesignIndexEntry | undefined,
  requestClassId: string,
): ServiceTimeMs | undefined =>
  (designIndex.writeRequestClassIds.has(requestClassId)
    ? entry?.resolved.writeServiceTimeMs
    : undefined) ?? entry?.resolved.serviceTimeMs;

export interface HoldingTime {
  holdingTimeMeanMs: number;
  effectiveHoldingTimeMeanMs: number;
  network?: ClosedNetwork;
}

/** What one request class at a node brings to its holding time, with its share of the served rate. */
interface RequestClassHold {
  share: number;
  serviceP50Ms: number;
  serviceP99Ms: number;
  ownWorkP50Ms: number;
  ownWorkP99Ms: number;
  callWaitP50Ms: number;
  callWaitP99Ms: number;
  /** The share of the requests that the slowest call refuses, and the wait of the other calls. */
  refused: { share: number; edge: Edge; othersP50Ms: number; othersP99Ms: number } | undefined;
  /** The calls of a node where fewer than all of the requests make one of them: MODEL §1.7. */
  mixedCalls: readonly HoldCall[] | undefined;
}

interface HoldPart {
  waitP50Ms: number;
  waitP99Ms: number;
  requestShare: number;
}

/** Each set of `parts` without `call`, and with it. Sets with the same two waits join. */
const withCall = (parts: readonly HoldPart[], call: HoldCall): HoldPart[] => {
  const callShare = Math.min(1, call.requestShare);
  const next: HoldPart[] = [];
  const add = (waitP50Ms: number, waitP99Ms: number, requestShare: number): void => {
    const same = next.find((part) => part.waitP50Ms === waitP50Ms && part.waitP99Ms === waitP99Ms);
    if (same) same.requestShare += requestShare;
    else next.push({ waitP50Ms, waitP99Ms, requestShare });
  };
  for (const part of parts) {
    if (callShare < 1) {
      add(part.waitP50Ms, part.waitP99Ms, part.requestShare * (1 - callShare));
    }
    add(
      Math.max(part.waitP50Ms, call.waitP50Ms),
      Math.max(part.waitP99Ms, call.waitP99Ms),
      part.requestShare * callShare,
    );
  }
  return next;
};

/**
 * The mean of `toPartMean` over the sets of calls that a request can make, each set by the share
 * of the requests that make it. The calls are independent. The wait of a set is its longest call
 * at each track.
 */
export const toMixedMean = (
  calls: readonly HoldCall[],
  without: Edge | undefined,
  toPartMean: (waitP50Ms: number, waitP99Ms: number) => number,
): number =>
  calls
    .filter((call) => call.edge !== without)
    .reduce<HoldPart[]>(withCall, [{ waitP50Ms: 0, waitP99Ms: 0, requestShare: 1 }])
    .reduce((sum, part) => sum + part.requestShare * toPartMean(part.waitP50Ms, part.waitP99Ms), 0);

const listRequestClassHolds = (
  iteration: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): RequestClassHold[] => {
  const { designIndex } = iteration;
  const seen = new Set([nodeId]);
  const getOwnWorkMs = (serviceMs: number): number =>
    terms.isFull
      ? serviceMs
      : getNodeLatencyMs(serviceMs, terms.stretchFactor, terms.bufferDrainMs, false);
  const servedHere = [...getRatesAt(nodeId, iteration.served)].filter(([, rate]) => rate > 0);
  const servedTotal = servedHere.reduce((sum, [, rate]) => sum + rate, 0);

  return servedHere.map(([requestClassId, rate]) => {
    const serviceTime = getServiceTimeMs(designIndex, terms.entry, requestClassId);
    const { callWaitP99Ms, callWaitP50Ms, slowest, holdCalls } = walkDownstream(
      iteration,
      nodeId,
      requestClassId,
      seen,
    );
    const refusedShare =
      slowest && getEdgeAttempts(slowest.edge, requestClassId) <= 1
        ? getShedRateFor(getNodeIterationTerms(iteration, slowest.edge.to.nodeId), requestClassId)
        : 0;
    const serviceP50Ms = serviceTime?.p50 ?? 0;
    const serviceP99Ms = serviceTime?.p99 ?? 0;

    return {
      share: rate / servedTotal,
      serviceP50Ms,
      serviceP99Ms,
      ownWorkP50Ms: getOwnWorkMs(serviceP50Ms),
      ownWorkP99Ms: getOwnWorkMs(serviceP99Ms),
      callWaitP50Ms,
      callWaitP99Ms,
      refused:
        slowest && refusedShare > 0
          ? {
              share: refusedShare,
              edge: slowest.edge,
              othersP50Ms: slowest.othersP50Ms,
              othersP99Ms: slowest.othersMs,
            }
          : undefined,
      mixedCalls: holdCalls,
    };
  });
};

const toHoldingTimeMeanMs = (
  means: Means,
  hold: RequestClassHold,
  ownP50Ms: number,
  ownP99Ms: number,
): number => {
  const { mixedCalls, refused } = hold;
  if (mixedCalls === undefined) {
    const admittedMs = getCachedMean(
      means,
      ownP50Ms + hold.callWaitP50Ms,
      ownP99Ms + hold.callWaitP99Ms,
    );
    if (refused === undefined) return admittedMs;
    const refusedMs = getCachedMean(
      means,
      ownP50Ms + refused.othersP50Ms,
      ownP99Ms + refused.othersP99Ms,
    );
    return (1 - refused.share) * admittedMs + refused.share * refusedMs;
  }
  const toPartMeanMs = (waitP50Ms: number, waitP99Ms: number): number =>
    getCachedMean(means, ownP50Ms + waitP50Ms, ownP99Ms + waitP99Ms);
  const admittedMs = toMixedMean(mixedCalls, undefined, toPartMeanMs);
  if (refused === undefined) return admittedMs;
  const refusedMs = toMixedMean(mixedCalls, refused.edge, toPartMeanMs);
  return (1 - refused.share) * admittedMs + refused.share * refusedMs;
};

/** The own work of a request class, as a share of its holding time (MODEL §1.7). */
const getOwnWorkShare = (hold: RequestClassHold): number => {
  const ownWorkMeanMs = toMean(hold.ownWorkP50Ms, hold.ownWorkP99Ms);
  const { mixedCalls, refused } = hold;
  const admittedWaitMs =
    mixedCalls === undefined
      ? toMean(hold.callWaitP50Ms, hold.callWaitP99Ms)
      : toMixedMean(mixedCalls, undefined, toMean);
  const refusedWaitMs =
    refused === undefined
      ? 0
      : mixedCalls === undefined
        ? toMean(refused.othersP50Ms, refused.othersP99Ms)
        : toMixedMean(mixedCalls, refused.edge, toMean);
  const callWaitMeanMs =
    refused === undefined
      ? admittedWaitMs
      : (1 - refused.share) * admittedWaitMs + refused.share * refusedWaitMs;
  const meanTotalMs = ownWorkMeanMs + callWaitMeanMs;
  return meanTotalMs > 0 ? ownWorkMeanMs / meanTotalMs : 1;
};

export const getHoldingTime = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): HoldingTime => {
  const { means } = round.designIndex;
  const resolved = terms.entry?.resolved;
  const holds = listRequestClassHolds(round, nodeId, terms);
  const serviceTime = resolved?.serviceTimeMs;
  const idleMeanMs = getCachedMean(means, serviceTime?.p50 ?? 0, serviceTime?.p99 ?? 0);
  const { holdingTimeMeanMs, bareHoldingTimeMeanMs, ownWorkMeanMs } =
    holds.length === 0
      ? {
          holdingTimeMeanMs: idleMeanMs,
          bareHoldingTimeMeanMs: idleMeanMs,
          ownWorkMeanMs: idleMeanMs,
        }
      : holds.reduce(
          (sum, hold) => ({
            holdingTimeMeanMs:
              sum.holdingTimeMeanMs +
              hold.share * toHoldingTimeMeanMs(means, hold, hold.ownWorkP50Ms, hold.ownWorkP99Ms),
            bareHoldingTimeMeanMs:
              sum.bareHoldingTimeMeanMs +
              hold.share * toHoldingTimeMeanMs(means, hold, hold.serviceP50Ms, hold.serviceP99Ms),
            ownWorkMeanMs:
              sum.ownWorkMeanMs +
              hold.share * getCachedMean(means, hold.serviceP50Ms, hold.serviceP99Ms),
          }),
          { holdingTimeMeanMs: 0, bareHoldingTimeMeanMs: 0, ownWorkMeanMs: 0 },
        );
  if (
    !resolved ||
    resolved.concurrency <= 0 ||
    resolved.parallelServers <= 0 ||
    ownWorkMeanMs <= 0
  ) {
    return { holdingTimeMeanMs, effectiveHoldingTimeMeanMs: holdingTimeMeanMs };
  }

  const serviceDemandMeanMs = ownWorkMeanMs * getContendedShareOfMean(resolved, idleMeanMs);
  const network: ClosedNetwork = {
    threadCount: resolved.concurrency,
    serverCount: Math.max(1, resolved.parallelServers),
    serviceDemandMeanMs,
    callWaitMeanMs: Math.max(0, bareHoldingTimeMeanMs - serviceDemandMeanMs),
    ownWorkMeanMs,
    variabilityRatio: round.designIndex.poolVariabilityRatios.get(nodeId) ?? 1,
  };
  const replicaCeilingRps = getClosedNetworkRps(network);
  return {
    holdingTimeMeanMs,
    effectiveHoldingTimeMeanMs: (resolved.concurrency / replicaCeilingRps) * 1000,
    network,
  };
};

export const getHoldingTimeMeanMs = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): number => getHoldingTime(round, nodeId, terms).holdingTimeMeanMs;

export interface HoldingTimeSplit {
  holdingTimeMeanMs: number;
  ownWorkMs: number;
  callWaitMs: number;
}

/** The mean holding time as own work and call wait, each a share of it (MODEL §1.7). */
export const getHoldingTimeSplit = (
  iteration: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): HoldingTimeSplit => {
  const holdingTimeMeanMs = getHoldingTimeMeanMs(iteration, nodeId, terms);
  const holds = listRequestClassHolds(iteration, nodeId, terms);
  const ownWorkPartMs =
    holds.length === 0
      ? holdingTimeMeanMs
      : holds.reduce(
          (sum, hold) =>
            sum +
            hold.share *
              toHoldingTimeMeanMs(
                iteration.designIndex.means,
                hold,
                hold.ownWorkP50Ms,
                hold.ownWorkP99Ms,
              ) *
              getOwnWorkShare(hold),
          0,
        );
  const ownWorkMs = Math.min(ownWorkPartMs, holdingTimeMeanMs);
  return { holdingTimeMeanMs, ownWorkMs, callWaitMs: holdingTimeMeanMs - ownWorkMs };
};

export const getEffectiveHoldingTimeMeanMs = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): number => getHoldingTime(round, nodeId, terms).effectiveHoldingTimeMeanMs;

/**
 * The rate that a full node empties its queue at. The limit of a measured pool can lie between the
 * shed threshold and the rate of the node. The threshold admits less than that pool serves, so the
 * search sets no ceiling, and the pool still holds back a queue that is full.
 */
const findFullServiceRps = (
  iteration: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): number => {
  const resolved = terms.entry?.resolved;
  const isPoolRead =
    resolved !== undefined &&
    resolved.concurrency > 0 &&
    !iteration.ceilings.has(nodeId) &&
    iteration.designIndex.poolVariabilityRatios.has(nodeId);
  if (!isPoolRead) return terms.serviceRps;

  const { network } = getHoldingTime(iteration, nodeId, terms);
  if (!network) return terms.serviceRps;
  const poolRps = (terms.threads / resolved.concurrency) * getClosedNetworkRps(network);
  const isAboveThreshold = poolRps >= terms.serviceRps * resolved.shedAbove;
  return isAboveThreshold ? Math.min(terms.serviceRps, poolRps) : terms.serviceRps;
};

const getFullServiceRps = (
  iteration: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): number => {
  const known = iteration.fullServiceRpsByNode.get(nodeId);
  if (known !== undefined) return known;

  // A synchronous cycle asks for this node again while its hold is still being walked. That
  // re-entry reads the rate that the node has with no pool, as in `getNodePoolWaitMeanMs`.
  iteration.fullServiceRpsByNode.set(nodeId, terms.serviceRps);
  const fullServiceRps = findFullServiceRps(iteration, nodeId, terms);
  iteration.fullServiceRpsByNode.set(nodeId, fullServiceRps);
  return fullServiceRps;
};

const getNodePoolWaitMeanMs = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): number => {
  const cached = round.poolWaits.get(nodeId);
  if (cached !== undefined) return cached;

  // A synchronous cycle of full nodes asks for this one again while its hold is
  // still being walked. That re-entry reads no pool wait, as a cycle re-entry
  // reads no downstream term of this round.
  round.poolWaits.set(nodeId, 0);
  if (terms.isFull) {
    const fullPoolWaitMeanMs = getPoolWaitMeanMs(
      terms.threads,
      getFullServiceRps(round, nodeId, terms),
      getHoldingTimeMeanMs(round, nodeId, terms),
    );
    round.poolWaits.set(nodeId, fullPoolWaitMeanMs);
    return fullPoolWaitMeanMs;
  }
  const poolWait = getPoolWaitBelowLimit(round, nodeId, terms);
  round.poolWaits.set(nodeId, poolWait.meanMs);
  round.poolWaitP99ByNode.set(nodeId, poolWait.p99Ms);
  return poolWait.meanMs;
};

interface PoolWait {
  meanMs: number;
  p99Ms: number;
}

const ZERO_POOL_WAIT: PoolWait = { meanMs: 0, p99Ms: 0 };

/**
 * The p99 of a wait that is 0 for the share `1 − poolWaitShare` of the requests
 * and exponential for the rest: 1% of the requests wait longer than
 * `(mean ÷ share) × ln(100 × share)`. It is not below the mean of the wait, and
 * not above the wait of a full queue. Without that upper limit, a pool just
 * below its limit has a longer p99 than the full pool.
 */
const getPoolWaitP99Ms = (
  meanMs: number,
  poolWaitShare: number,
  fullQueueWaitMs: number,
): number =>
  poolWaitShare > 0.01
    ? Math.max(
        meanMs,
        Math.min(fullQueueWaitMs, (meanMs / poolWaitShare) * log(100 * poolWaitShare)),
      )
    : meanMs;

const getPoolWaitBelowLimit = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): PoolWait => {
  const resolved = terms.entry?.resolved;
  if (!resolved || resolved.concurrency <= 0 || terms.threads <= 0) return ZERO_POOL_WAIT;
  if (!canCeilingBind(round.designIndex, nodeId)) return ZERO_POOL_WAIT;
  const { network: measuredNetwork } = getHoldingTime(round, nodeId, terms);
  if (!measuredNetwork) return ZERO_POOL_WAIT;
  const replicaCount = terms.threads / resolved.concurrency;
  const replicaServedRps = sumRpsAt(nodeId, round.served) / replicaCount;
  const exponentialNetwork: ClosedNetwork = { ...measuredNetwork, variabilityRatio: 1 };
  // Past the threshold the event simulation cannot measure the wait, so the longer one stays.
  const isExponentialWaitKept =
    terms.isPastShedThreshold && replicaServedRps < getClosedNetworkRps(exponentialNetwork);
  const network = isExponentialWaitKept ? exponentialNetwork : measuredNetwork;
  const replicaCeilingRps = getClosedNetworkRps(network);
  const fullQueueWaitMs =
    Number.isFinite(resolved.queueCapacity) && replicaCeilingRps > 0
      ? (resolved.queueCapacity / replicaCeilingRps) * 1000
      : Infinity;
  if (!round.isTrial && replicaServedRps >= replicaCeilingRps && Number.isFinite(fullQueueWaitMs)) {
    round.fullPoolNodeIds.add(nodeId);
    return { meanMs: fullQueueWaitMs, p99Ms: fullQueueWaitMs };
  }
  const closedNetworkWait = getCachedPoolWait(round.designIndex.poolWaits, network, {
    offeredRps: replicaServedRps,
    queueCapacityCount: resolved.queueCapacity,
  });
  const meanMs = Math.max(
    0,
    closedNetworkWait.poolWaitMeanMs - network.ownWorkMeanMs * (terms.stretchFactor - 1),
  );
  return {
    meanMs,
    p99Ms: getPoolWaitP99Ms(meanMs, closedNetworkWait.poolWaitShare, fullQueueWaitMs),
  };
};

interface LatencyQuantiles {
  p50Ms: number;
  p99Ms: number;
}

const getLatencyWithPoolWait = (
  p50Ms: number,
  p99Ms: number,
  poolWait: PoolWait,
): LatencyQuantiles =>
  poolWait.meanMs > 0
    ? {
        p50Ms: p50Ms + poolWait.meanMs * Math.LN2,
        p99Ms: Math.max(p99Ms + poolWait.meanMs, toMean(p50Ms, p99Ms) + poolWait.p99Ms),
      }
    : { p50Ms, p99Ms };

export function walkNode(
  round: IterationWalk,
  nodeId: string,
  requestClassId: string,
  visiting: ReadonlySet<string>,
): WalkResult {
  const { designIndex, memo } = round;

  const memoKey = `${nodeId} ${requestClassId}`;
  const cached = memo.get(memoKey);
  if (cached) return cached;
  if (designIndex.work) designIndex.work.nodeWalkCount += 1;

  const terms = getNodeIterationTerms(round, nodeId);
  const { entry, stretchFactor, drainMs, bufferDrainMs, isFull } = terms;
  const nodeErrorRate = getNodeErrorRateFor(terms, requestClassId);

  /*
   * The service time for THIS request class, which is the node's default unless the
   * component said a write costs more.
   *
   * Only the latency reads it. Everything that sizes the node — `parallelServers`,
   * the congestion width, `Cs²` — stays on the default, because those are
   * properties of a fleet and a fleet has one of each whatever mix it serves.
   * The extra work a write does is charged to CAPACITY separately, through
   * `writeServiceRatio` in `writeChargeMultiplier`.
   */
  const serviceTime = getServiceTimeMs(designIndex, entry, requestClassId);
  const serviceP99 = serviceTime?.p99 ?? 0;
  const serviceP50 = serviceTime?.p50 ?? 0;
  const poolWait = getNodePoolWaitMeanMs(round, nodeId, terms);
  const belowLimitPoolWait: PoolWait = isFull
    ? ZERO_POOL_WAIT
    : { meanMs: poolWait, p99Ms: round.poolWaitP99ByNode.get(nodeId) ?? poolWait };
  const fullServiceRps = isFull ? getFullServiceRps(round, nodeId, terms) : 0;
  const heldBackRatio = fullServiceRps > 0 ? terms.serviceRps / fullServiceRps : 1;
  const latencyDrainMs = isFull ? drainMs * heldBackRatio : bufferDrainMs;
  const nodeP99 = getNodeLatencyMs(serviceP99, stretchFactor, latencyDrainMs, isFull, poolWait);
  const nodeP50 = getNodeLatencyMs(serviceP50, stretchFactor, latencyDrainMs, isFull, poolWait);

  if (visiting.has(nodeId)) {
    const seed = round.previous?.get(nodeId)?.get(requestClassId);
    const callWaitP99Ms = seed?.callWaitP99Ms ?? 0;
    const callWaitP50Ms = seed?.callWaitP50Ms ?? 0;
    const inheritedRate = seed?.inheritedErrorRate ?? 0;
    const latency = getLatencyWithPoolWait(
      nodeP50 + callWaitP50Ms,
      nodeP99 + callWaitP99Ms,
      belowLimitPoolWait,
    );

    return {
      latencyMs: latency.p99Ms,
      breakdown: {
        serviceMs: serviceP99,
        queueingMs: latency.p99Ms - serviceP99 - callWaitP99Ms,
        callWaitMs: callWaitP99Ms,
      },
      latencyP50Ms: latency.p50Ms,
      callWaitP50Ms,
      errorRate: combineErrorRates(nodeErrorRate, inheritedRate),
      errorBreakdown: {
        nodeErrorRate,
        inheritedErrorRate: inheritedRate,
        breakerRejectedRate: seed?.breakerRejectedRate ?? 0,
      },
      enteredCycle: true,
    };
  }

  // Only a node on a cycle can be met again on its own path, and a copy of the path for each node
  // is what made a deep chain cost the square of its depth.
  const seen = designIndex.waitCycleNodeIds.has(nodeId) ? new Set(visiting).add(nodeId) : visiting;
  const { children, callWaitP99Ms, callWaitP50Ms, enteredCycle } = walkDownstream(
    round,
    nodeId,
    requestClassId,
    seen,
  );
  const latency = getLatencyWithPoolWait(
    nodeP50 + callWaitP50Ms,
    nodeP99 + callWaitP99Ms,
    belowLimitPoolWait,
  );
  const latencyMs = latency.p99Ms;
  const latencyP50Ms = latency.p50Ms;

  const residuals = children.map(({ edge, reach, edgeErrorRate }) => {
    if (reach <= 0) return 0;

    // A declared breaker's own guaranteed rejection is combined in BEFORE
    // `attenuateResidual`, so a fallback declared alongside it also catches
    // what the breaker itself rejects. `combineErrorRates` reads as "two
    // independent chances the same attempt fails", but its algebra —
    // `f + r − fr` — is exactly "certain failure with probability f, else r"
    // too: conditioning on whether the breaker rejected the call collapses to
    // the same expression either way, so this is not a coincidental reuse.
    const residual = attenuateResidual(
      combineErrorRates(
        getBreakerOpenShare(edge),
        getResidualErrorRate(
          edgeErrorRate,
          getEdgeAttempts(edge, requestClassId),
          getEdgeRetryBudgetShare(edge, requestClassId),
        ),
      ),
      edge.fallback,
    );
    const fanout = getRequestClassValueOr<number>(edge.fanout, requestClassId, 1);
    // Weighted by reach — law of total probability, since only the requests
    // that made the call can inherit its failure. This is the line that stops
    // a dead store failing the 85% of reads its cache never sent there.
    return reach * getFanoutErrorRate(residual, fanout);
  });

  // The SAME shape as `residuals` above, isolating just the breaker's own
  // guaranteed-fail share — `ErrorBreakdown.breakerRejectedRate`'s working. No
  // `getFanoutErrorRate` here: a breaker gates the logical request once,
  // not each of its fanned-out calls independently, so the probability this
  // request was rejected does not compound with fan-out the way a genuine
  // per-call failure does.
  const breakerResiduals = children.map(({ edge, reach }) => {
    const openShare = getBreakerOpenShare(edge);
    if (reach <= 0 || openShare <= 0) return 0;

    return reach * attenuateResidual(openShare, edge.fallback);
  });

  const inheritedErrorRate = combineErrorRates(...residuals);
  const errorRate = combineErrorRates(nodeErrorRate, inheritedErrorRate);
  const hasEnteredCycle = enteredCycle;

  const walkResult: WalkResult = {
    latencyMs,
    breakdown: {
      serviceMs: serviceP99,
      queueingMs: latencyMs - serviceP99 - callWaitP99Ms,
      callWaitMs: callWaitP99Ms,
    },
    latencyP50Ms,
    callWaitP50Ms,
    errorRate,
    errorBreakdown: {
      nodeErrorRate,
      inheritedErrorRate,
      breakerRejectedRate: combineErrorRates(...breakerResiduals),
    },
    enteredCycle: hasEnteredCycle,
  };
  // A node on a cycle is not memoised once its walk entered the cycle: where the guard fires
  // depends on the path that reached it. A node off every cycle reaches no node of its own path,
  // so its answer is the same from every path.
  if (!hasEnteredCycle || !designIndex.waitCycleNodeIds.has(nodeId)) memo.set(memoKey, walkResult);

  return walkResult;
}
