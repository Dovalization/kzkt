import {
  getRatesAt,
  getRequestClassValueOr,
  type RequestClassRates,
  sumRpsAt,
} from "./by-request-class";
import {
  type ClosedNetwork,
  getClosedNetworkRps,
  getPoolWait,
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
  getResidualErrorRate,
} from "./edge";
import {
  getNodeErrorRateFor,
  getNodeIterationTerms,
  getShedRateFor,
  type NodeIterationTerms,
} from "./iteration-terms";
import { toMean, TRACKS } from "./lognormal";
import { getContendedShareOfMean, getNodeLatencyMs, type ServiceTimeMs } from "./node";

import type { DesignIndex, DesignIndexEntry } from "./design-index";
import type { Edge } from "kzkt/design/design";
import type { ErrorBreakdown, LatencySplit } from "kzkt/simulation/output";

/**
 * One round's answer: every node, every request class, walked once.
 *
 * **Split from `graph.ts` when that file crossed its line budget, and the seam
 * was the one its own module doc already named** — it said it tied the pieces
 * together "across the whole graph AND across rounds", which is two jobs. This
 * is the first: what one pass over the graph derives, given a fixed offered
 * load. `graph.ts` keeps the second, the iteration that decides what that load
 * should be.
 *
 * The walk is post-order — children before parents — because at each node both
 * latency and failure are pure functions of children already final. They are
 * computed together rather than in two passes: `getEdgeTimeoutRate` needs only the
 * target's latency, `getEdgeErrorRate` needs that plus the target's own failure
 * rate, and `getResidualErrorRate` feeds the CALLER's failure one level up, so
 * sequencing them as two walks would need a second pass with a circular
 * dependency between them.
 */

/**
 * One node, for one request class, in one round: its own latency and failure rate,
 * folded together with the downstream services it waits on.
 *
 * A node's failure rate is the LAST thing computed at it, not the first —
 * `getEdgeTimeoutRate` needs only the target's latency, `getEdgeErrorRate` needs
 * that plus the target's own failure rate, and `getResidualErrorRate` feeds the
 * CALLER's failure rate one level up. Latency and failure are computed
 * together in one post-order walk (children before parent) because at each
 * node both are pure functions of children already final — sequencing them
 * as two separate walks would need a second pass with a circular dependency
 * between them.
 *
 * Latency is per request class, matching the schema: `carries` zeroes an edge's
 * reach when a request class does not use it, and `timeoutMs`/`retry`/`fanout` are
 * all `ByRequestClass`, so two request classes can walk different waits through the
 * same node. `NodeState.latencyP99Ms` still shows one number — the worst
 * request class's, taken in `solve.ts` — because the board has one line, not
 * because the walk is request-class-blind.
 *
 * Memoized on `(nodeId, requestClassId)`, but only when the walk did not hit its own
 * cycle guard — caching a truncated result would make a cyclic design's answer
 * depend on which path reached a node first, rather than being the same
 * regardless of path.
 *
 * Everything fixed for the whole round travels in `IterationWalk`, so the recursive
 * call carries only what actually varies down the graph: which node, which
 * request class, and what is already on the stack.
 */
export interface WalkResult {
  latencyMs: number;
  /**
   * Where `latencyMs` went, and it SUMS to `latencyMs` by construction rather
   * than by a reconciliation step — every term is one of the two already on the
   * line that computes it.
   *
   * Emitted because "343ms" alone cannot answer the question a user actually
   * has, which is whether this node is slow or merely WAITING on something slow.
   * A client with no service time of its own reads 100% downstream, which is the
   * honest reading of a source that only forwards.
   */
  breakdown: LatencySplit;
  /**
   * The same walk on the registry's stated p50.
   *
   * Carried rather than scaled from `latencyMs`, because `serviceTimeMs.p50` is
   * a number a contributor supplied and the alternative was a constant. The
   * declared pairs are not exponential — 45/12, 18/3, 4/1, against the 6.64 an
   * exponential demands — so no single ratio derives one from the other, and
   * `system.p50` was `p99 × 0.35` with nothing behind the 0.35.
   *
   * Walking both costs one more `max` per node and keeps the two consistent by
   * construction: same queueing factor, same timeout truncation, same expected
   * attempts.
   */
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
  /** Where `errorRate` came from — see `ErrorBreakdown`. Combines rather than sums. */
  errorBreakdown: ErrorBreakdown;
  /**
   * True if this result, or any child's, re-entered a node already on the walk
   * stack — the signature of a synchronous cycle.
   *
   * It reports a fact about the WALK rather than a defect in the answer. The
   * seed the re-entry reads is last round's, so a cycle's latency converges
   * over rounds the way its load does; what this drives is the check that it
   * actually did.
   */
  enteredCycle: boolean;
}

/**
 * What a cycle re-enters into: last round's answer for the part of a node's
 * cost that lies BEYOND it.
 *
 * Its own service and queueing are recomputed from this round's load rather
 * than carried, because those are functions of load and load has already
 * moved. Only the downstream terms are self-referential, so only they need a
 * previous value — and seeding with all zeros is exactly the truncation this
 * replaced, which is what makes round one, and every acyclic design, identical
 * to before.
 */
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
  /**
   * Last round's downstream terms, or nothing on the first round.
   *
   * **This is the whole of the change that puts latency into the fixed
   * point.** `walkNode` used to answer a re-entry with the node's own latency
   * and no downstream term at all, which under-reported latency — therefore
   * timeout rate, therefore retries — in exactly the topology most likely to
   * have a storm, and said so in a finding. Reading last round's value instead
   * makes latency iterate alongside load: a cycle whose wait is bounded (by a
   * timeout, or by the drain plateau) settles, and one that is genuinely
   * unbounded is reported as unbounded rather than as a floor.
   */
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
  /**
   * The nodes whose thread pool binds this round, at the rate it lets through.
   * A node absent from it is held by its rate or by nothing.
   */
  ceilings: ReadonlyMap<string, number>;
  /** Shared across every node and request class in the round; see the note above. */
  memo: Map<string, WalkResult>;
  /** One node's own terms, derived once per round and read by every request class's walk. */
  nodeTerms: Map<string, NodeIterationTerms>;
  /** What a node's callers wait for beyond it, per request class — see `walkDownstream`. */
  downstream: Map<string, Downstream>;
  /** The wait in a full node for a thread beyond the mean hold, once per node. */
  poolWaits: Map<string, number>;
  /** The p99 of the pool wait in a node below its limit, once per node. */
  poolWaitP99ByNode: Map<string, number>;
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

export interface Downstream {
  children: readonly WalkedChild[];
  callWaitP99Ms: number;
  callWaitP50Ms: number;
  /** The call that sets the p99 wait, and the two waits with that call left out. */
  slowest?: { edge: Edge; othersMs: number; othersP50Ms: number };
  enteredCycle: boolean;
}

/**
 * What a node waits for beyond itself, for one request class: each synchronous child
 * walked, and the slowest of them per quantile. `seen` already holds the node.
 *
 * Its own function because two readers need it: the node's latency, and the
 * mean hold of a full node, which reads every request class before any one is done.
 */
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
      // What fraction of this node's requests, for this request class, actually make
      // the call down this edge: the node's own forwarded fraction (a cache
      // sends only its misses), times the edge's share, and zero outright when
      // `carries` excludes the request class. One number drives both halves below,
      // because the wait a request might suffer and the failure it might
      // inherit are both conditional on the same event — the request actually
      // going down the edge.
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

  // The slowest synchronous child decides the wait, per quantile — but only
  // among the children enough requests actually visit. The q-quantile of a
  // mixture cannot live on a path fewer than 1−q of requests take, so each
  // track keeps a child only when its reach clears that bar. Behind an
  // 85%-hit cache the store stays in the p99 (15% of requests miss, far more
  // than 1%) and leaves the p50 — the median request is a hit and never goes
  // downstream, which is the latency a cache buys and the walk previously
  // never showed. Which child is slowest can still differ between tracks; a
  // p50 path is not the p99 path scaled down. This is a two-point reading of
  // the mixture, and its one sharp edge is stated rather than hidden: a reach
  // crossing 1−q moves that track in a step, not a slide.
  //
  // A fanned-out edge waits for the slowest of its N parallel calls, so the
  // target's latency is widened through `maxOfN` — its own two walked
  // quantiles, requantiled at q^(1/N) — before the timeout truncates it.
  // The timeout side stays per call, deliberately: each of the N calls races
  // the timeout on its own, and what fan-out multiplies about FAILURE is
  // already `getFanoutErrorRate`'s to say.
  //
  // Fitted once per child and read at both tracks — the mixture a retried call
  // inverts depends on the edge and its target, not on the level. Only for the
  // children the p99 can see: a child under that gate is under the p50's too.
  const waits = children
    .filter(({ reach }) => reach > 1 - TRACKS.p99)
    .map(({ edge, reach, result, edgeErrorRate }) => ({
      edge,
      reach,
      waitMs: getEdgeWaitMsByQuantile(
        edge,
        requestClassId,
        {
          target: { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
          errorRate: edgeErrorRate,
          parallelCalls: getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
        },
        designIndex.retriedWaits,
      ),
    }));

  const buildEdgeWaitsAt = (q: number): EdgeWait[] =>
    waits
      .filter(({ reach }) => reach > 1 - q)
      .map(({ edge, waitMs }) => ({ edge, waitMs: waitMs(q) }));
  const p99Waits = buildEdgeWaitsAt(TRACKS.p99);
  const p50Waits = buildEdgeWaitsAt(TRACKS.p50);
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
    ...(slowestEdge && {
      slowest: {
        edge: slowestEdge,
        othersMs: getLongestWaitMs(p99Waits, slowestEdge),
        othersP50Ms: getLongestWaitMs(p50Waits, slowestEdge),
      },
    }),
    enteredCycle: children.some(({ result }) => result.enteredCycle),
  };
  if (!downstream.enteredCycle) round.downstream.set(memoKey, downstream);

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
  refused: { share: number; othersP50Ms: number; othersP99Ms: number } | undefined;
}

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
    const { callWaitP99Ms, callWaitP50Ms, slowest } = walkDownstream(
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
          ? { share: refusedShare, othersP50Ms: slowest.othersP50Ms, othersP99Ms: slowest.othersMs }
          : undefined,
    };
  });
};

const toHoldingTimeMeanMs = (
  hold: RequestClassHold,
  ownP50Ms: number,
  ownP99Ms: number,
): number => {
  const admittedMs = toMean(ownP50Ms + hold.callWaitP50Ms, ownP99Ms + hold.callWaitP99Ms);
  if (hold.refused === undefined) return admittedMs;
  const { share, othersP50Ms, othersP99Ms } = hold.refused;
  const refusedMs = toMean(ownP50Ms + othersP50Ms, ownP99Ms + othersP99Ms);
  return (1 - share) * admittedMs + share * refusedMs;
};

/** The own work of a request class, as a share of its holding time (MODEL §1.7). */
const getOwnWorkShare = (hold: RequestClassHold): number => {
  const ownWorkMeanMs = toMean(hold.ownWorkP50Ms, hold.ownWorkP99Ms);
  const admittedWaitMs = toMean(hold.callWaitP50Ms, hold.callWaitP99Ms);
  const callWaitMeanMs =
    hold.refused === undefined
      ? admittedWaitMs
      : (1 - hold.refused.share) * admittedWaitMs +
        hold.refused.share * toMean(hold.refused.othersP50Ms, hold.refused.othersP99Ms);
  const meanTotalMs = ownWorkMeanMs + callWaitMeanMs;
  return meanTotalMs > 0 ? ownWorkMeanMs / meanTotalMs : 1;
};

/**
 * How long a request holds a thread at this node, on average over the traffic
 * it serves, and the closed network of one replica's pool where it has one.
 * The effective holding time is `threads ÷` the most that closed network
 * serves, which counts the wait for a server inside the threads.
 */
export const getHoldingTime = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): HoldingTime => {
  const resolved = terms.entry?.resolved;
  const holds = listRequestClassHolds(round, nodeId, terms);
  const serviceTime = resolved?.serviceTimeMs;
  const idleMeanMs = toMean(serviceTime?.p50 ?? 0, serviceTime?.p99 ?? 0);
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
              hold.share * toHoldingTimeMeanMs(hold, hold.ownWorkP50Ms, hold.ownWorkP99Ms),
            bareHoldingTimeMeanMs:
              sum.bareHoldingTimeMeanMs +
              hold.share * toHoldingTimeMeanMs(hold, hold.serviceP50Ms, hold.serviceP99Ms),
            ownWorkMeanMs:
              sum.ownWorkMeanMs + hold.share * toMean(hold.serviceP50Ms, hold.serviceP99Ms),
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

  const serviceDemandMeanMs = ownWorkMeanMs * getContendedShareOfMean(resolved);
  const network: ClosedNetwork = {
    threadCount: resolved.concurrency,
    serverCount: Math.max(1, resolved.parallelServers),
    serviceDemandMeanMs,
    callWaitMeanMs: Math.max(0, bareHoldingTimeMeanMs - serviceDemandMeanMs),
    ownWorkMeanMs,
  };
  const replicaCeilingRps = getClosedNetworkRps(network);
  return {
    holdingTimeMeanMs,
    effectiveHoldingTimeMeanMs: (resolved.concurrency / replicaCeilingRps) * 1000,
    network,
  };
};

/**
 * How long a request holds a thread at this node, on average over the traffic
 * it serves: its own work and its wait on synchronous calls. A full node's own
 * work is not inflated, as in `nodeLatencyMs`, and the wait in the queue in
 * front is never in it.
 *
 * Walked from the node itself, so the answer does not depend on which path
 * reached it.
 */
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
              toHoldingTimeMeanMs(hold, hold.ownWorkP50Ms, hold.ownWorkP99Ms) *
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
      terms.serviceRps,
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

/**
 * The pool wait of a node below its limit, from its closed network: the closed
 * network's whole wait, less the wait for a server that the congestion factor
 * already charges to the node's own work.
 *
 * A node that no ceiling can limit has none, because nothing answers for the
 * arrivals above the limit of its pool. Where its rate comes from its threads,
 * the threads are its servers and the congestion factor charges the whole wait.
 */
const getPoolWaitBelowLimit = (
  round: IterationWalk,
  nodeId: string,
  terms: NodeIterationTerms,
): PoolWait => {
  const resolved = terms.entry?.resolved;
  if (!resolved || resolved.concurrency <= 0 || terms.threads <= 0) return ZERO_POOL_WAIT;
  if (!canCeilingBind(round.designIndex, nodeId)) return ZERO_POOL_WAIT;
  const { network } = getHoldingTime(round, nodeId, terms);
  if (!network) return ZERO_POOL_WAIT;
  const replicaCount = terms.threads / resolved.concurrency;
  const replicaServedRps = sumRpsAt(nodeId, round.served) / replicaCount;
  const replicaCeilingRps = getClosedNetworkRps(network);
  const fullQueueWaitMs =
    Number.isFinite(resolved.queueCapacity) && replicaCeilingRps > 0
      ? (resolved.queueCapacity / replicaCeilingRps) * 1000
      : Infinity;
  if (!round.isTrial && replicaServedRps >= replicaCeilingRps && Number.isFinite(fullQueueWaitMs)) {
    round.fullPoolNodeIds.add(nodeId);
    return { meanMs: fullQueueWaitMs, p99Ms: fullQueueWaitMs };
  }
  const closedNetworkWait = getPoolWait(network, {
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

/**
 * A latency with a pool wait. The p50 gets the median of an exponential wait,
 * which is `ln 2 ×` its mean. The p99 is the larger of two sums: the p99 of one
 * part with the mean of the other.
 */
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
   * `writeServiceRatio` in `chargedLoad`.
   */
  const serviceTime = getServiceTimeMs(designIndex, entry, requestClassId);
  const serviceP99 = serviceTime?.p99 ?? 0;
  const serviceP50 = serviceTime?.p50 ?? 0;
  const poolWait = getNodePoolWaitMeanMs(round, nodeId, terms);
  const belowLimitPoolWait: PoolWait = isFull
    ? ZERO_POOL_WAIT
    : { meanMs: poolWait, p99Ms: round.poolWaitP99ByNode.get(nodeId) ?? poolWait };
  const latencyDrainMs = isFull ? drainMs : bufferDrainMs;
  const nodeP99 = getNodeLatencyMs(serviceP99, stretchFactor, latencyDrainMs, isFull, poolWait);
  const nodeP50 = getNodeLatencyMs(serviceP50, stretchFactor, latencyDrainMs, isFull, poolWait);

  if (visiting.has(nodeId)) {
    // The guard still stops the recursion — walking on would not terminate —
    // but the wait beyond this node is no longer invented as zero. It is what
    // the last round found, which is the same relationship `advanceIteration` has
    // to load: this round's answer is a function of the last one's.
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

  // With no synchronous cycle the walk never returns to a node on its path, and a copy of the
  // path for each node is what made a deep chain cost the square of its depth.
  const seen = designIndex.waitCycleNodeIds.size === 0 ? visiting : new Set(visiting).add(nodeId);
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

  // Nested rather than spread directly, so `errorBreakdown` and `errorRate` cannot drift.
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
  // Still not memoised through a cycle: whether the guard fires at all depends
  // on the path that reached this node, so caching one path's answer would make
  // the round depend on traversal order rather than on the design.
  if (!hasEnteredCycle) memo.set(memoKey, walkResult);

  return walkResult;
}
