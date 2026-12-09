import { forSegmentOr, ratesAt, type SegmentRates, totalRateAt } from "./by-segment";
import {
  type ClosedNetwork,
  computeClosedNetworkRps,
  computePoolWait,
  poolWaitMs,
} from "./closed-network";
import { log } from "./correctly-rounded";
import { canCeilingBind } from "./design-index";
import {
  attenuateResidual,
  breakerOpenFraction,
  combineFailures,
  edgeAttempts,
  edgeFailureRate,
  edgeReach,
  edgeRetryBudget,
  edgeWaitByQuantile,
  fanoutAmplifiedFailure,
  residualFailure,
} from "./edge";
import { toMean, TRACKS } from "./lognormal";
import { computeContendedShareOfMean, nodeLatencyMs } from "./node";
import { type NodeRoundTerms, nodeRoundTerms } from "./round-terms";

import type { DesignIndex, DesignIndexEntry } from "./design-index";
import type { Edge } from "kzkt/design/design";
import type { ErrorBreakdown, LatencySplit } from "kzkt/simulation/output";

/**
 * One round's answer: every node, every segment, walked once.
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
 * computed together rather than in two passes: `edgeTimeoutRate` needs only the
 * target's latency, `edgeFailureRate` needs that plus the target's own failure
 * rate, and `residualFailure` feeds the CALLER's failure one level up, so
 * sequencing them as two walks would need a second pass with a circular
 * dependency between them.
 */

/**
 * One node, for one segment, in one round: its own latency and failure rate,
 * folded together with the downstream services it waits on.
 *
 * A node's failure rate is the LAST thing computed at it, not the first —
 * `edgeTimeoutRate` needs only the target's latency, `edgeFailureRate` needs
 * that plus the target's own failure rate, and `residualFailure` feeds the
 * CALLER's failure rate one level up. Latency and failure are computed
 * together in one post-order walk (children before parent) because at each
 * node both are pure functions of children already final — sequencing them
 * as two separate walks would need a second pass with a circular dependency
 * between them.
 *
 * Latency is per-segment, matching the schema: `carries` zeroes an edge's
 * reach when a segment does not use it, and `timeoutMs`/`retry`/`fanout` are
 * all `BySegment`, so two segments can walk different waits through the
 * same node. `NodeState.latencyMs` still shows one number — the worst
 * segment's, taken in `solve.ts` — because the board has one line, not
 * because the walk is segment-blind.
 *
 * Memoized on `(nodeId, segmentId)`, but only when the walk did not hit its own
 * cycle guard — caching a truncated result would make a cyclic design's answer
 * depend on which path reached a node first, rather than being the same
 * regardless of path.
 *
 * Everything fixed for the whole round travels in `RoundWalk`, so the recursive
 * call carries only what actually varies down the graph: which node, which
 * segment, and what is already on the stack.
 */
interface WalkResult {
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
  downstreamP50Ms: number;
  failureRate: number;
  /** Where `failureRate` came from — see `ErrorBreakdown`. Combines rather than sums. */
  failureBreakdown: ErrorBreakdown;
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
  downstreamP99Ms: number;
  downstreamP50Ms: number;
  inheritedFailureRate: number;
  breakerRejectedRate: number;
}

export interface RoundWalk {
  designIndex: DesignIndex;
  offered: ReadonlyMap<string, SegmentRates>;
  served: ReadonlyMap<string, SegmentRates>;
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
  /** Shared across every node and segment in the round; see the note above. */
  memo: Map<string, WalkResult>;
  /** One node's own terms, derived once per round and read by every segment's walk. */
  nodeTerms: Map<string, NodeRoundTerms>;
  /** What a node's callers wait for beyond it, per segment — see `walkDownstream`. */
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
  edgeFailure: number;
}

interface Downstream {
  children: readonly WalkedChild[];
  downstreamMs: number;
  downstreamP50Ms: number;
  enteredCycle: boolean;
}

/**
 * What a node waits for beyond itself, for one segment: each synchronous child
 * walked, and the slowest of them per quantile. `seen` already holds the node.
 *
 * Its own function because two readers need it: the node's latency, and the
 * mean hold of a full node, which reads every segment before any one is done.
 */
/** The call's step wait, where the walk does not already see its target's queue full. */
const stepWaitOn = (round: RoundWalk, edge: Edge): number => {
  const waitMs = round.stepWaits.get(edge.id);
  return waitMs === undefined || nodeRoundTerms(round, edge.to.node).isFull ? 0 : waitMs;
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

const withStepWait = (result: WalkResult, stepWaitMs: number): WalkResult =>
  stepWaitMs > 0
    ? {
        ...result,
        latencyMs: result.latencyMs + stepWaitMs,
        latencyP50Ms: result.latencyP50Ms + stepWaitMs,
      }
    : result;

function walkDownstream(
  round: RoundWalk,
  nodeId: string,
  segmentId: string,
  seen: ReadonlySet<string>,
): Downstream {
  const memoKey = `${nodeId} ${segmentId}`;
  const cached = round.downstream.get(memoKey);
  if (cached) return cached;

  const { designIndex } = round;
  const entry = designIndex.nodes.get(nodeId);

  // Each child's edge failure rate is computed once, up front, because both
  // halves of this node's answer need it: the wait, because it decides how many
  // attempts actually happen, and the residual, because it is what survives
  // them. Deriving it twice would let latency and failure disagree about how
  // often the same call failed.
  const children = (designIndex.waitEligibleEdges.get(nodeId) ?? []).map((edge) => {
    const result = withStepWait(
      walkNode(round, edge.to.node, segmentId, seen),
      stepWaitOn(round, edge),
    );
    return {
      edge,
      // What fraction of this node's requests, for this segment, actually make
      // the call down this edge: the node's own forwarded fraction (a cache
      // sends only its misses), times the edge's share, and zero outright when
      // `carries` excludes the segment. One number drives both halves below,
      // because the wait a request might suffer and the failure it might
      // inherit are both conditional on the same event — the request actually
      // going down the edge.
      reach: edgeReach(
        edge,
        segmentId,
        entry?.component,
        entry?.resolved,
        designIndex.writeSegmentIds.has(segmentId),
      ),
      result,
      edgeFailure: edgeFailureRate(
        edge,
        segmentId,
        { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
        result.failureRate,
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
  // already `fanoutAmplifiedFailure`'s to say.
  //
  // Fitted once per child and read at both tracks — the mixture a retried call
  // inverts depends on the edge and its target, not on the level. Only for the
  // children the p99 can see: a child under that gate is under the p50's too.
  const waits = children
    .filter(({ reach }) => reach > 1 - TRACKS.p99)
    .map(({ edge, reach, result, edgeFailure }) => ({
      reach,
      waitMs: edgeWaitByQuantile(
        edge,
        segmentId,
        {
          target: { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
          failureRate: edgeFailure,
          parallelCalls: forSegmentOr<number>(edge.fanout, segmentId, 1),
        },
        designIndex.retriedWaits,
      ),
    }));

  const waitOn = (q: number): number =>
    Math.max(0, ...waits.filter(({ reach }) => reach > 1 - q).map(({ waitMs }) => waitMs(q)));

  const downstream: Downstream = {
    children,
    downstreamMs: waitOn(TRACKS.p99),
    downstreamP50Ms: waitOn(TRACKS.p50),
    enteredCycle: children.some(({ result }) => result.enteredCycle),
  };
  if (!downstream.enteredCycle) round.downstream.set(memoKey, downstream);

  return downstream;
}

/** The service time of one segment: the node's own, unless a write costs more. */
const segmentServiceTime = (
  designIndex: DesignIndex,
  entry: DesignIndexEntry | undefined,
  segmentId: string,
): { p50: number; p99: number } | undefined =>
  (designIndex.writeSegmentIds.has(segmentId) ? entry?.resolved.writeServiceTimeMs : undefined) ??
  entry?.resolved.serviceTimeMs;

/**
 * How long a request holds a thread at this node, on average over the traffic
 * it serves, and the closed network of one replica's pool where it has one.
 * The effective holding time is `threads ÷` the most that closed network
 * serves, which counts the wait for a server inside the threads.
 */
const computeHoldingTime = (
  round: RoundWalk,
  nodeId: string,
  terms: NodeRoundTerms,
): { holdingTimeMeanMs: number; effectiveHoldingTimeMeanMs: number; network?: ClosedNetwork } => {
  const { designIndex } = round;
  const seen = new Set([nodeId]);
  const resolved = terms.entry?.resolved;
  const segmentHold = (
    segmentId: string,
  ): { holdingTimeMeanMs: number; bareHoldingTimeMeanMs: number; ownWorkMeanMs: number } => {
    const serviceTime = segmentServiceTime(designIndex, terms.entry, segmentId);
    const own = (serviceMs: number): number =>
      terms.isFull
        ? serviceMs
        : nodeLatencyMs(serviceMs, terms.congestion, terms.bufferDrainMs, false);
    const { downstreamMs, downstreamP50Ms } = walkDownstream(round, nodeId, segmentId, seen);
    const p50 = serviceTime?.p50 ?? 0;
    const p99 = serviceTime?.p99 ?? 0;

    return {
      holdingTimeMeanMs: toMean(own(p50) + downstreamP50Ms, own(p99) + downstreamMs),
      bareHoldingTimeMeanMs: toMean(p50 + downstreamP50Ms, p99 + downstreamMs),
      ownWorkMeanMs: toMean(p50, p99),
    };
  };

  const servedHere = [...ratesAt(round.served, nodeId)].filter(([, rate]) => rate > 0);
  const servedTotal = servedHere.reduce((sum, [, rate]) => sum + rate, 0);
  const serviceTime = terms.entry?.resolved.serviceTimeMs;
  const idleMeanMs = toMean(serviceTime?.p50 ?? 0, serviceTime?.p99 ?? 0);
  const { holdingTimeMeanMs, bareHoldingTimeMeanMs, ownWorkMeanMs } =
    servedTotal <= 0
      ? {
          holdingTimeMeanMs: idleMeanMs,
          bareHoldingTimeMeanMs: idleMeanMs,
          ownWorkMeanMs: idleMeanMs,
        }
      : servedHere.reduce(
          (sum, [segmentId, rate]) => {
            const segment = segmentHold(segmentId);
            const share = rate / servedTotal;
            return {
              holdingTimeMeanMs: sum.holdingTimeMeanMs + share * segment.holdingTimeMeanMs,
              bareHoldingTimeMeanMs:
                sum.bareHoldingTimeMeanMs + share * segment.bareHoldingTimeMeanMs,
              ownWorkMeanMs: sum.ownWorkMeanMs + share * segment.ownWorkMeanMs,
            };
          },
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

  const serviceDemandMeanMs = ownWorkMeanMs * computeContendedShareOfMean(resolved);
  const network: ClosedNetwork = {
    threadCount: resolved.concurrency,
    serverCount: Math.max(1, resolved.parallelServers),
    serviceDemandMeanMs,
    callWaitMeanMs: Math.max(0, bareHoldingTimeMeanMs - serviceDemandMeanMs),
    ownWorkMeanMs,
  };
  const replicaCeilingRps = computeClosedNetworkRps(network);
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
const meanHoldMs = (round: RoundWalk, nodeId: string, terms: NodeRoundTerms): number =>
  computeHoldingTime(round, nodeId, terms).holdingTimeMeanMs;

const computeEffectiveHoldingTimeMeanMs = (
  round: RoundWalk,
  nodeId: string,
  terms: NodeRoundTerms,
): number => computeHoldingTime(round, nodeId, terms).effectiveHoldingTimeMeanMs;

const nodePoolWait = (round: RoundWalk, nodeId: string, terms: NodeRoundTerms): number => {
  const cached = round.poolWaits.get(nodeId);
  if (cached !== undefined) return cached;

  // A synchronous cycle of full nodes asks for this one again while its hold is
  // still being walked. That re-entry reads no pool wait, as a cycle re-entry
  // reads no downstream term of this round.
  round.poolWaits.set(nodeId, 0);
  if (terms.isFull) {
    const fullPoolWaitMeanMs = poolWaitMs(
      terms.threads,
      terms.workRps,
      meanHoldMs(round, nodeId, terms),
    );
    round.poolWaits.set(nodeId, fullPoolWaitMeanMs);
    return fullPoolWaitMeanMs;
  }
  const poolWait = computePoolWaitBelowLimit(round, nodeId, terms);
  round.poolWaits.set(nodeId, poolWait.meanMs);
  round.poolWaitP99ByNode.set(nodeId, poolWait.p99Ms);
  return poolWait.meanMs;
};

interface PoolWait {
  meanMs: number;
  p99Ms: number;
}

const NO_POOL_WAIT: PoolWait = { meanMs: 0, p99Ms: 0 };

/**
 * The p99 of a wait that is 0 for the share `1 − poolWaitShare` of the requests
 * and exponential for the rest: 1% of the requests wait longer than
 * `(mean ÷ share) × ln(100 × share)`. It is not below the mean of the wait, and
 * not above the wait of a full queue. Without that upper limit, a pool just
 * below its limit has a longer p99 than the full pool.
 */
const computePoolWaitP99Ms = (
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
const computePoolWaitBelowLimit = (
  round: RoundWalk,
  nodeId: string,
  terms: NodeRoundTerms,
): PoolWait => {
  const resolved = terms.entry?.resolved;
  if (!resolved || resolved.concurrency <= 0 || terms.threads <= 0) return NO_POOL_WAIT;
  if (!canCeilingBind(round.designIndex, nodeId)) return NO_POOL_WAIT;
  const { network } = computeHoldingTime(round, nodeId, terms);
  if (!network) return NO_POOL_WAIT;
  const replicaCount = terms.threads / resolved.concurrency;
  const replicaServedRps = totalRateAt(round.served, nodeId) / replicaCount;
  const replicaCeilingRps = computeClosedNetworkRps(network);
  const fullQueueWaitMs =
    Number.isFinite(resolved.queueDepth) && replicaCeilingRps > 0
      ? (resolved.queueDepth / replicaCeilingRps) * 1000
      : Infinity;
  if (!round.isTrial && replicaServedRps >= replicaCeilingRps && Number.isFinite(fullQueueWaitMs)) {
    round.fullPoolNodeIds.add(nodeId);
    return { meanMs: fullQueueWaitMs, p99Ms: fullQueueWaitMs };
  }
  const closedNetworkWait = computePoolWait(network, {
    offeredRps: replicaServedRps,
    queueCapacityCount: resolved.queueDepth,
  });
  const meanMs = Math.max(
    0,
    closedNetworkWait.poolWaitMeanMs - network.ownWorkMeanMs * (terms.congestion - 1),
  );
  return {
    meanMs,
    p99Ms: computePoolWaitP99Ms(meanMs, closedNetworkWait.poolWaitShare, fullQueueWaitMs),
  };
};

/**
 * A latency with a pool wait. The p50 gets the median of an exponential wait,
 * which is `ln 2 ×` its mean. The p99 is the larger of two sums: the p99 of one
 * part with the mean of the other.
 */
const computeLatencyWithPoolWait = (
  p50Ms: number,
  p99Ms: number,
  poolWait: PoolWait,
): { p50Ms: number; p99Ms: number } =>
  poolWait.meanMs > 0
    ? {
        p50Ms: p50Ms + poolWait.meanMs * Math.LN2,
        p99Ms: Math.max(p99Ms + poolWait.meanMs, toMean(p50Ms, p99Ms) + poolWait.p99Ms),
      }
    : { p50Ms, p99Ms };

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
  return terms.drainMs + poolWaitMs(terms.threads, terms.workRps, meanHoldMs(round, nodeId, terms));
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
  threads: number;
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
          threads: terms.threads,
          meanHoldMs: meanHold,
          poolWaitMs: poolWaitMs(terms.threads, terms.workRps, meanHold),
        },
      ];
    }),
  );
};

function walkNode(
  round: RoundWalk,
  nodeId: string,
  segmentId: string,
  visiting: ReadonlySet<string>,
): WalkResult {
  const { designIndex, memo } = round;

  const memoKey = `${nodeId} ${segmentId}`;
  const cached = memo.get(memoKey);
  if (cached) return cached;

  const terms = nodeRoundTerms(round, nodeId);
  const { entry, congestion, drainMs, bufferDrainMs, isFull, nodeFailureRate } = terms;

  /*
   * The service time for THIS segment, which is the node's default unless the
   * component said a write costs more.
   *
   * Only the latency reads it. Everything that sizes the node — `parallelServers`,
   * the congestion width, `Cs²` — stays on the default, because those are
   * properties of a fleet and a fleet has one of each whatever mix it serves.
   * The extra work a write does is charged to CAPACITY separately, through
   * `writeServiceRatio` in `chargedLoad`.
   */
  const serviceTime = segmentServiceTime(designIndex, entry, segmentId);
  const serviceP99 = serviceTime?.p99 ?? 0;
  const serviceP50 = serviceTime?.p50 ?? 0;
  const poolWait = nodePoolWait(round, nodeId, terms);
  const belowLimitPoolWait: PoolWait = isFull
    ? NO_POOL_WAIT
    : { meanMs: poolWait, p99Ms: round.poolWaitP99ByNode.get(nodeId) ?? poolWait };
  const latencyDrainMs = isFull ? drainMs : bufferDrainMs;
  const nodeP99 = nodeLatencyMs(serviceP99, congestion, latencyDrainMs, isFull, poolWait);
  const nodeP50 = nodeLatencyMs(serviceP50, congestion, latencyDrainMs, isFull, poolWait);

  if (visiting.has(nodeId)) {
    // The guard still stops the recursion — walking on would not terminate —
    // but the wait beyond this node is no longer invented as zero. It is what
    // the last round found, which is the same relationship `advanceRound` has
    // to load: this round's answer is a function of the last one's.
    const seed = round.previous?.get(nodeId)?.get(segmentId);
    const downstreamMs = seed?.downstreamP99Ms ?? 0;
    const downstreamP50Ms = seed?.downstreamP50Ms ?? 0;
    const inheritedRate = seed?.inheritedFailureRate ?? 0;
    const latency = computeLatencyWithPoolWait(
      nodeP50 + downstreamP50Ms,
      nodeP99 + downstreamMs,
      belowLimitPoolWait,
    );

    return {
      latencyMs: latency.p99Ms,
      breakdown: {
        serviceMs: serviceP99,
        queueingMs: latency.p99Ms - serviceP99 - downstreamMs,
        downstreamMs,
      },
      latencyP50Ms: latency.p50Ms,
      downstreamP50Ms,
      failureRate: combineFailures(nodeFailureRate, inheritedRate),
      failureBreakdown: {
        nodeRate: nodeFailureRate,
        inheritedRate,
        breakerRejectedRate: seed?.breakerRejectedRate ?? 0,
      },
      enteredCycle: true,
    };
  }

  // With no synchronous cycle the walk never returns to a node on its path, and a copy of the
  // path for each node is what made a deep chain cost the square of its depth.
  const seen = designIndex.waitCycleNodeIds.size === 0 ? visiting : new Set(visiting).add(nodeId);
  const { children, downstreamMs, downstreamP50Ms, enteredCycle } = walkDownstream(
    round,
    nodeId,
    segmentId,
    seen,
  );
  const latency = computeLatencyWithPoolWait(
    nodeP50 + downstreamP50Ms,
    nodeP99 + downstreamMs,
    belowLimitPoolWait,
  );
  const latencyMs = latency.p99Ms;
  const latencyP50Ms = latency.p50Ms;

  const residuals = children.map(({ edge, reach, edgeFailure }) => {
    if (reach <= 0) return 0;

    // A declared breaker's own guaranteed rejection is combined in BEFORE
    // `attenuateResidual`, so a fallback declared alongside it also catches
    // what the breaker itself rejects. `combineFailures` reads as "two
    // independent chances the same attempt fails", but its algebra —
    // `f + r − fr` — is exactly "certain failure with probability f, else r"
    // too: conditioning on whether the breaker rejected the call collapses to
    // the same expression either way, so this is not a coincidental reuse.
    const residual = attenuateResidual(
      combineFailures(
        breakerOpenFraction(edge),
        residualFailure(
          edgeFailure,
          edgeAttempts(edge, segmentId),
          edgeRetryBudget(edge, segmentId),
        ),
      ),
      edge.fallback,
    );
    const fanout = forSegmentOr<number>(edge.fanout, segmentId, 1);
    // Weighted by reach — law of total probability, since only the requests
    // that made the call can inherit its failure. This is the line that stops
    // a dead store failing the 85% of reads its cache never sent there.
    return reach * fanoutAmplifiedFailure(residual, fanout);
  });

  // The SAME shape as `residuals` above, isolating just the breaker's own
  // guaranteed-fail share — `ErrorBreakdown.breakerRejectedRate`'s working. No
  // `fanoutAmplifiedFailure` here: a breaker gates the logical request once,
  // not each of its fanned-out calls independently, so the probability this
  // request was rejected does not compound with fan-out the way a genuine
  // per-call failure does.
  const breakerResiduals = children.map(({ edge, reach }) => {
    const openFraction = breakerOpenFraction(edge);
    if (reach <= 0 || openFraction <= 0) return 0;

    return reach * attenuateResidual(openFraction, edge.fallback);
  });

  // Nested rather than spread directly, so `failureBreakdown` and `failureRate` cannot drift.
  const inheritedFailureRate = combineFailures(...residuals);
  const failureRate = combineFailures(nodeFailureRate, inheritedFailureRate);
  const hasEnteredCycle = enteredCycle;

  const walkResult: WalkResult = {
    latencyMs,
    breakdown: {
      serviceMs: serviceP99,
      queueingMs: latencyMs - serviceP99 - downstreamMs,
      downstreamMs,
    },
    latencyP50Ms,
    downstreamP50Ms,
    failureRate,
    failureBreakdown: {
      nodeRate: nodeFailureRate,
      inheritedRate: inheritedFailureRate,
      breakerRejectedRate: combineFailures(...breakerResiduals),
    },
    enteredCycle: hasEnteredCycle,
  };
  // Still not memoised through a cycle: whether the guard fires at all depends
  // on the path that reached this node, so caching one path's answer would make
  // the round depend on traversal order rather than on the design.
  if (!hasEnteredCycle) memo.set(memoKey, walkResult);

  return walkResult;
}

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
