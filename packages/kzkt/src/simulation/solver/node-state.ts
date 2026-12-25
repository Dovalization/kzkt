import { toNodeStatus } from "kzkt/simulation/node-status";

import { getRatesAt, isByRequestClassWrapped, type RequestClassRates } from "./by-request-class";
import { getEdgeBaseRps } from "./edge";
import { toMean } from "./lognormal";
import {
  type Capacity,
  getChargedRps,
  type ResolvedCapacity,
  writeChargeMultiplier,
  writeServiceRatio,
} from "./node";

import type { DesignIndex } from "./design-index";
import type { Flow } from "./graph";
import type { CeilingTerms } from "./iteration-facts";
import type { NodeInstance } from "kzkt/design/design";
import type { LoadStatus } from "kzkt/primitives";
import type { Archetype } from "kzkt/registry/component";
import type { Derivation, ErrorBreakdown, LatencySplit, NodeState } from "kzkt/simulation/output";

function deriveUtilisation(
  settled: LastIterationNode,
  contributors: NonNullable<Derivation["contributors"]>,
): Derivation {
  const { offeredRps, conformingRps, writeRps, capacity, replicas, resolved } = settled;
  const isRateLimited = conformingRps < offeredRps;
  const isSkewed = capacity.shards > 1 && capacity.hottestShardShare > 1 / capacity.shards;

  const writeCost = writeChargeMultiplier(settled.archetype, replicas, capacity, resolved);
  const isReplicationBound = writeCost > 1 && writeRps > 0;
  /*
   * `writeCost` is a PRODUCT once a component declares a write time — replicas
   * that each apply the write, times how much longer it takes than a read — and
   * a term a user cannot rebuild from the ones beside it is the failure this
   * derivation exists to avoid. So the slower half is shown separately, and
   * only when it is not 1: a store that says nothing about writes keeps exactly
   * the derivation it had.
   */
  const writeSlowdown = writeServiceRatio(resolved);

  const loadLabel = isRateLimited ? "conforming" : "offered";
  const offeredTerm = isReplicationBound ? "(reads + writeCost × writes)" : loadLabel;
  // `toCapacity`'s own form, so the terms below give the result above them.
  const capacityTerm = isSkewed
    ? "min(replicas × replicaCapacityRps, max(1, replicas / shards) × replicaCapacityRps / hottestShardShare)"
    : "(replicas × replicaCapacityRps)";

  return {
    equation: `utilisation = ${offeredTerm} / ${capacityTerm}`,
    terms: [
      ...(isRateLimited ? [{ label: "offered", value: offeredRps, unit: "rps" as const }] : []),
      ...(isReplicationBound
        ? [
            { label: "reads", value: conformingRps - writeRps, unit: "rps" as const },
            { label: "writes", value: writeRps, unit: "rps" as const },
            { label: "writeCost", value: writeCost, unit: "count" as const },
            ...(writeSlowdown === 1
              ? []
              : [{ label: "writeSlowdown", value: writeSlowdown, unit: "count" as const }]),
          ]
        : [{ label: loadLabel, value: conformingRps, unit: "rps" as const }]),
      // The fleet that produced this number, which is the scaled one wherever a
      // policy grew it. Showing the declared count would print working that
      // does not reach the answer above it.
      { label: "replicas", value: replicas, unit: "count" },
      { label: "replicaCapacityRps", value: resolved.replicaCapacityRps, unit: "rps" },
      ...(isSkewed ? [{ label: "shards", value: capacity.shards, unit: "count" as const }] : []),
      ...(isSkewed
        ? [
            {
              label: "hottestShardShare",
              value: capacity.hottestShardShare,
              unit: "percent" as const,
            },
          ]
        : []),
    ],
    result: getChargedRps(conformingRps, writeRps, writeCost) / capacity.effectiveRps,
    ...(contributors.length > 0 ? { contributors } : {}),
  };
}

export interface LastIterationNode {
  node: NodeInstance;
  archetype: Archetype | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
  /**
   * The machines this node settled at, which is `node.replicas` unless an
   * autoscaling policy grew it.
   *
   * Carried rather than recomputed by every reader, because it is a function of
   * the settled offered load and a reader holding only the node would get the
   * floor and not know it. Every per-replica figure here is multiplied out
   * across THIS, not across the declared count.
   */
  replicas: number;
  offeredByRequestClass: RequestClassRates;
  servedByRequestClass: RequestClassRates;
  offeredRps: number;
  /** What the node let in past its rate limit. `offeredRps` where the node states no limit. */
  conformingRps: number;
  conformingByRequestClass: RequestClassRates;
  /**
   * The write share of what the node let in. Carried rather than recomputed
   * because `utilisation` is charged with it and the derivation has to show
   * the same split the number was made from — see `writeCostMultiplier`.
   */
  writeRps: number;
  throughputRps: number;
  utilisation: number;
  /**
   * Multiplied out across replicas here. `Baseline` states it per replica
   * — "All values are per replica. The solver multiplies by `replicas`" — and
   * used unmultiplied, a six-replica service looked six times more crowded
   * than it was.
   */
  concurrencyLimit: number;
}

export const toLoadStatus = (settled: LastIterationNode, isPoolBound: boolean): LoadStatus => {
  const { offeredRps, utilisation, resolved, replicas } = settled;

  const hasCapacity = resolved.replicaCapacityRps > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (hasCapacity && utilisation >= 1) return "saturated";
  if (hasCapacity && utilisation > resolved.shedAbove) return "shedding";
  // After the fleet's own statuses: a fleet that is full behind its limit needs more of
  // itself, and that is the larger problem.
  if (settled.conformingRps < offeredRps) return "limited";
  if (!hasCapacity) return "healthy";
  if (isPoolBound) return "queueing";

  return "healthy";
};

export const findContributorsTo = (
  nodeId: string,
  designIndex: DesignIndex,
  flow: Flow,
  edgePositions: ReadonlyMap<string, number>,
): NonNullable<Derivation["contributors"]> => {
  const getPosition = ({ edgeId }: { edgeId: string }) => edgePositions.get(edgeId) ?? 0;
  const contributions = (designIndex.incomingEdges.get(nodeId) ?? [])
    .flatMap((edge) => {
      const sourceEntry = designIndex.nodes.get(edge.from.nodeId);

      return [...getRatesAt(edge.from.nodeId, flow.served)]
        .filter(([requestClassId]) => !edge.carries || edge.carries.includes(requestClassId))
        .map(([requestClassId, rate]) => ({
          edgeId: edge.id,
          requestClassId,
          rps: getEdgeBaseRps(
            edge,
            requestClassId,
            rate,
            sourceEntry?.component,
            sourceEntry?.resolved,
            designIndex.writeRequestClassIds.has(requestClassId),
          ),
        }));
    })
    .sort((left, right) => right.rps - left.rps || getPosition(left) - getPosition(right));

  const total = contributions.reduce((sum, each) => sum + each.rps, 0);
  return contributions.map((contribution) => ({
    ...contribution,
    sharePct: total > 0 ? (contribution.rps / total) * 100 : 0,
  }));
};

/**
 * What this store's utilisation would be if the key were distributed evenly —
 * offered against the EVEN-KEY capacity, before the skew penalty.
 *
 * `utilisation` divides by `effectiveRps`, which already has the penalty folded
 * in. The distance between the two is the penalty, and that distance is the
 * only thing about a hot partition that a rule can match on without also
 * matching every store that is merely busy.
 */
const toEvenlyDistributedUtilisation = (capacity: Capacity, offeredRps: number): number =>
  capacity.nominalRps > 0 ? offeredRps / capacity.nominalRps : 0;

/**
 * One failure rate for a node that has one per request class, weighted by how much
 * load each request class carries.
 *
 * `NodeState.errorRate` has no request class dimension to key off, so a request class
 * carrying most of the traffic should dominate it — the same weighting
 * `getWeightedTimeoutRate` uses for `EdgeState.timeoutRate`, for the same reason. An
 * unweighted mean would let a trickle of failing batch traffic read as though
 * the whole node were failing.
 */
const getWeightedErrorRate = (
  settled: LastIterationNode,
  errorRateByRequestClass: RequestClassRates,
): number => {
  if (settled.offeredRps <= 0) return 0;

  const weighted = [...settled.offeredByRequestClass].reduce(
    (sum, [requestClassId, rate]) =>
      sum + (errorRateByRequestClass.get(requestClassId) ?? 0) * rate,
    0,
  );

  return weighted / settled.offeredRps;
};

/**
 * `getWeightedErrorRate`, on both halves of `ErrorBreakdown` at once.
 *
 * Weighting `nodeErrorRate` and `inheritedErrorRate` separately and combining the two
 * results afterward is not the same number `combineErrorRates` on each
 * request class's total would give — that product does not distribute over an
 * average — so `errorBreakdown` on the card is an approximation of
 * `errorRate`'s own request class mix, not a reconstruction of it. Each half is
 * still an honest offered-weighted reading of what it names.
 */
const getWeightedBreakdown = (
  settled: LastIterationNode,
  breakdownByRequestClass: ReadonlyMap<string, ErrorBreakdown>,
): ErrorBreakdown => {
  if (settled.offeredRps <= 0)
    return { nodeErrorRate: 0, inheritedErrorRate: 0, breakerRejectedRate: 0 };

  const weighted = [...settled.offeredByRequestClass].reduce(
    (sum, [requestClassId, rate]) => {
      const breakdown = breakdownByRequestClass.get(requestClassId);
      return breakdown
        ? {
            nodeErrorRate: sum.nodeErrorRate + breakdown.nodeErrorRate * rate,
            inheritedErrorRate: sum.inheritedErrorRate + breakdown.inheritedErrorRate * rate,
            breakerRejectedRate: sum.breakerRejectedRate + breakdown.breakerRejectedRate * rate,
          }
        : sum;
    },
    { nodeErrorRate: 0, inheritedErrorRate: 0, breakerRejectedRate: 0 },
  );

  return {
    nodeErrorRate: weighted.nodeErrorRate / settled.offeredRps,
    inheritedErrorRate: weighted.inheritedErrorRate / settled.offeredRps,
    breakerRejectedRate: weighted.breakerRejectedRate / settled.offeredRps,
  };
};

const buildRequestClassStates = (
  settled: LastIterationNode,
  errorRateByRequestClass: RequestClassRates,
): NonNullable<NodeState["byRequestClass"]> =>
  Object.fromEntries(
    [...settled.offeredByRequestClass].map(([requestClassId, offeredRps]) => [
      requestClassId,
      {
        offeredRps,
        throughputRps: settled.servedByRequestClass.get(requestClassId) ?? 0,
        errorRate: errorRateByRequestClass.get(requestClassId) ?? 0,
        ...(settled.node.rateLimitRps === undefined
          ? {}
          : { conformingRps: settled.conformingByRequestClass.get(requestClassId) ?? 0 }),
      },
    ]),
  );

const toQueueDepth = (inFlight: number, settled: LastIterationNode): number => {
  const waiting = Math.max(0, inFlight - settled.concurrencyLimit);
  // An undeclared queue resolves to `Infinity`, so `min(waiting, …)` needs no
  // branch — see `ResolvedCapacity`.
  const bound = settled.replicas === 0 ? 0 : settled.resolved.queueCapacity * settled.replicas;

  return Math.min(waiting, bound);
};

interface WalkedFacts {
  /** The worst request class's tail — the one number a node face has room for. */
  latencyMs: number;
  /** That same request class's median. */
  latencyP50Ms: number;
  /** That same request class's attribution, so the parts sum to the whole. */
  latencySplit: LatencySplit | undefined;
  errorRateByRequestClass: RequestClassRates;
  errorBreakdownByRequestClass: ReadonlyMap<string, ErrorBreakdown>;
  /**
   * Both tracks per request class, uncollapsed. Occupancy sums over request classes and
   * needs each one's own pair; collapsing to the worst first is what made a
   * slow minority request class charge its wait to all the traffic.
   */
  latencyByRequestClass: RequestClassRates;
  latencyP50ByRequestClass: RequestClassRates;
  contributors: NonNullable<Derivation["contributors"]>;
  canCeilingBind: boolean;
  isPoolAtLimit: boolean;
  ceiling?: {
    rps: number;
    terms: CeilingTerms;
    /** The edge whose call holds the most of this node's threads. */
    waitedOnEdgeId: string | undefined;
  };
}

/**
 * The share of the mean holding time below which a pool wait is the precision of the
 * ceiling search, not a wait. Searched ceilings leave 1e-5 ms where none is.
 */
const POOL_WAIT_SHARE = 1e-3;

const derivePoolCeiling = ({
  rps,
  terms,
  waitedOnEdgeId,
}: NonNullable<WalkedFacts["ceiling"]>): Derivation => {
  const hasPoolWait = terms.poolWaitMeanMs > POOL_WAIT_SHARE * terms.holdingTimeMeanMs;

  return {
    equation: hasPoolWait
      ? "ceiling = threads / (ownWork + callWait + poolWait)"
      : "ceiling = threads / (ownWork + callWait)",
    terms: [
      { label: "threads", value: terms.threads, unit: "count" },
      { label: "ownWork", value: terms.ownWorkMs, unit: "ms" },
      { label: "callWait", value: terms.callWaitMs, unit: "ms" },
      ...(hasPoolWait
        ? [
            {
              label: "poolWait",
              value: terms.poolWaitMeanMs,
              unit: "ms" as const,
              ...(waitedOnEdgeId === undefined ? {} : { fromEdge: waitedOnEdgeId }),
            },
          ]
        : []),
    ],
    result: rps,
  };
};

const getInFlight = (
  servedByRequestClass: RequestClassRates,
  latencyP50ByRequestClass: RequestClassRates,
  latencyByRequestClass: RequestClassRates,
): number =>
  [...servedByRequestClass].reduce(
    (sum, [requestClassId, throughputRps]) =>
      sum +
      (throughputRps *
        toMean(
          latencyP50ByRequestClass.get(requestClassId) ?? 0,
          latencyByRequestClass.get(requestClassId) ?? 0,
        )) /
        1000,
    0,
  );

const toRateLimitState = (
  rateLimitRps: NonNullable<NodeInstance["rateLimitRps"]>,
  conformingRps: number,
): NonNullable<NodeState["rateLimit"]> =>
  isByRequestClassWrapped(rateLimitRps)
    ? { conformingRps }
    : { limitRps: rateLimitRps, conformingRps };

export const toNodeState = (
  settled: LastIterationNode,
  {
    latencyMs,
    latencyP50Ms,
    latencySplit,
    errorRateByRequestClass,
    errorBreakdownByRequestClass,
    latencyByRequestClass,
    latencyP50ByRequestClass,
    contributors,
    canCeilingBind,
    isPoolAtLimit,
    ceiling,
  }: WalkedFacts,
): NodeState => {
  const inFlight = getInFlight(
    settled.servedByRequestClass,
    latencyP50ByRequestClass,
    latencyByRequestClass,
  );
  const isPoolBound = canCeilingBind
    ? isPoolAtLimit || (ceiling !== undefined && settled.throughputRps >= ceiling.rps * (1 - 1e-6))
    : settled.concurrencyLimit > 0 && inFlight >= settled.concurrencyLimit;

  const errorRate = getWeightedErrorRate(settled, errorRateByRequestClass);
  const loadStatus = toLoadStatus(settled, isPoolBound);

  return {
    offeredRps: settled.offeredRps,
    throughputRps: settled.throughputRps,
    byRequestClass: buildRequestClassStates(settled, errorRateByRequestClass),
    utilisation: settled.utilisation,
    backlog: toQueueDepth(inFlight, settled),
    // On the resolved ceiling rather than on the archetype, unlike `hitRate`
    // below: `service` covers both an app server and a socket server, and only
    // one of them measures its capacity in slots.
    ...(settled.resolved.isRateFromConcurrency && settled.concurrencyLimit > 0
      ? { inFlight: { count: inFlight, limit: settled.concurrencyLimit } }
      : {}),
    ...(settled.node.rateLimitRps === undefined
      ? {}
      : { rateLimit: toRateLimitState(settled.node.rateLimitRps, settled.conformingRps) }),
    // The SERVED population's wait. A request shed at the door fails fast and
    // is not in this number, which is the right reading rather than a gap: the
    // alternative is an average over two populations, one of which waited
    // essentially nothing, and that describes neither.
    latencyP99Ms: latencyMs,
    latencyP50Ms,
    ...(latencySplit ? { latencyP99BreakdownMs: latencySplit } : {}),
    errorRate,
    errorBreakdown: getWeightedBreakdown(settled, errorBreakdownByRequestClass),
    loadStatus,
    status: toNodeStatus({ loadStatus, errorRate, isUnconverged: false }),
    // On the archetype, not on the number being non-zero: a cache configured to miss
    // everything still HAS a hit rate, and `hitRate: 0` is the most interesting
    // reading it can produce.
    ...(settled.archetype === "cache" ? { hitRate: settled.resolved.hitRate } : {}),
    replicas: settled.replicas,
    costUnits: settled.capacity.costUnits,
    ...(settled.capacity.shards > 1
      ? {
          evenlyDistributedUtilisation: toEvenlyDistributedUtilisation(
            settled.capacity,
            settled.offeredRps,
          ),
          // `nominalRps / effectiveRps` — algebraically the ratio of the two
          // utilisations, computed from capacities so it stays meaningful at
          // zero load, where a rule still wants "this key is skewed" to be
          // false only because nothing is being asked, not NaN.
          skewPenalty:
            settled.capacity.effectiveRps > 0
              ? settled.capacity.nominalRps / settled.capacity.effectiveRps
              : 1,
        }
      : {}),
    // A node with no capacity, a client, has no utilisation to derive: its equation would divide by zero.
    ...(settled.capacity.effectiveRps > 0
      ? { derivation: deriveUtilisation(settled, contributors) }
      : {}),
    ...(ceiling ? { ceilingDerivation: derivePoolCeiling(ceiling) } : {}),
    ...(ceiling?.waitedOnEdgeId === undefined ? {} : { waitedOnEdgeId: ceiling.waitedOnEdgeId }),
  };
};
