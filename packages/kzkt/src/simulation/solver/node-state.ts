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
import type { Archetype } from "kzkt/registry/component";
import type { Derivation, ErrorBreakdown, LatencySplit, NodeState } from "kzkt/simulation/output";

/**
 * Where the fixed point left one node, shaped into what a user sees.
 *
 * Split from `node.ts` when that file crossed its line budget, and the seam is
 * the one the file had already drawn in a section comment: everything before it
 * answers "what can this fleet absorb", which is a question about the REGISTRY
 * and the design; everything here answers "what happened to it", which is a
 * question about the settled flow. The first has no opinion about load and the
 * second is nothing but load, so they never needed to see each other's
 * internals — `LastIterationNode` is the whole of the contract between them.
 */

/**
 * The solver's working, shown to the user.
 *
 * Emitted from the first version rather than retrofitted. By the time a solver
 * has grown enough branches to need explaining, an instrumented re-run explains
 * a computation that has already drifted from the one that produced the number.
 */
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

  // Composed rather than enumerated: what a write costs, then which replicas
  // actually serve, then whether skew eats into what they can reach. Each
  // clause appears only when it moves the number, so an untouched store still
  // reads as one product.
  const loadLabel = isRateLimited ? "conforming" : "offered";
  const offeredTerm = isReplicationBound ? "(reads + writes × writeCost)" : loadLabel;
  // `toCapacity`'s own form, so the terms below give the result above them.
  const capacityTerm = isSkewed
    ? "min(replicas × replicaCapacityRps, max(1, replicas ÷ shards) × replicaCapacityRps ÷ hottestShardShare)"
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

/**
 * Where the fixed point left one node: what it was offered, what it served, and
 * the capacity both are measured against.
 *
 * Derived for every node before any `NodeState` is shaped, because several of
 * these need each other — `utilisation` feeds `status`, `concurrencyLimit`
 * feeds `backlog`, and both need the resolved capacity rather than the
 * registry's.
 */
export interface LastIterationNode {
  node: NodeInstance;
  /** What KIND of thing this is, for the figures only an archetype has. */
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
  /** `conformingRps` for each request class. */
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

/**
 * Takes the settled node rather than five of its readings, because four of the
 * five were already fields of it — and unpacked, `offeredRps` and `utilisation`
 * and `replicas` are three bare numbers a caller can transpose (CS015). Only
 * `inFlightRatio` is derived at the call site, so only it travels alone.
 */
export const toStatus = (settled: LastIterationNode, isPoolBound: boolean): NodeState["status"] => {
  const { offeredRps, utilisation, resolved } = settled;
  const { replicas } = settled.node;

  // A source has no ceiling, so it is never anything but idle or healthy.
  const hasCapacity = resolved.replicaCapacityRps > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (hasCapacity && utilisation >= 1) return "saturated";
  // STRICTLY above, because `servedFraction` is: it caps served at
  // `effectiveRps × shedAbove`, so a node sitting exactly ON its threshold
  // serves every request it was offered. Read inclusively here, the two
  // disagreed — and not at a knife edge. Any node whose upstream's shed cap
  // equals its own capacity times its own threshold lands on it EXACTLY and
  // stays, at every traffic level above the upstream's saturation. Two app
  // servers in a chain do it, which is how it was found: a card reading
  // `Shedding 95%` beside `Shed 0.0%`, unchanged from 3x to 16x.
  // scope-simulation-audit N9.
  if (hasCapacity && utilisation > resolved.shedAbove) return "shedding";
  // After the fleet's own statuses: a fleet that is full behind its limit needs more of
  // itself, and that is the larger problem.
  if (settled.conformingRps < offeredRps) return "limited";
  if (!hasCapacity) return "healthy";
  /*
   * Little's Law, and the ONLY cause of this status: a node whose in-flight
   * work exceeds its concurrency is queueing even with throughput headroom,
   * which is how a healthy-looking service ends up stuck behind a saturated
   * database it calls synchronously.
   *
   * It used to fire on `utilisation >= 0.7` as well, and that half is gone.
   * The threshold was chosen when congestion at 0.7 was 3.3×; under a model
   * that knows how many servers a component has it is 1.00 to 1.05, so the
   * word promised a queue that was not there — a real board read `Queueing`
   * and `Queued 0` on a node whose tail was four tenths of a millisecond above
   * its declared one. Two arguments the codebase had already written down
   * settle it: `colours.ts` says a status colour means something is wrong, and
   * `renderUtilisationBar` says length is how full while the icon is how bad.
   * Throughput headroom is a fullness fact, and the gauge already draws it
   * positionally with each component's own `shedAbove` ticked on the track.
   *
   * Measured before it went: four node-rungs in the whole corpus changed, no
   * rule finding moved, and two breaking points disappeared that named nodes
   * which never shed at any rung on the ladder.
   * scope-simulation-audit N6.
   */
  if (isPoolBound) return "queueing";

  return "healthy";
};

/**
 * Which edges fed a node its load, largest first — the working behind
 * `Derivation.contributors`. Goes through `edgeContribution` for the same
 * reason `advanceIteration` and `edgeStates` do: before that extraction this omitted
 * the forwarded fraction, so an edge leaving a cache reported ten times the
 * load that actually arrived.
 */
export const findContributorsTo = (
  nodeId: string,
  designIndex: DesignIndex,
  flow: Flow,
): NonNullable<Derivation["contributors"]> => {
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
    .sort((left, right) => right.rps - left.rps);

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
 *
 * `nominalRps` is the counterfactual, and it used to be a separate
 * `evenKeyRps` that sat below it once replicas passed the shard count. That
 * field is gone: the leader bound applied to READS was what pushed it down, and
 * a partition is readable from every machine holding a copy of it, so an even
 * key reaches the fleet's own total and the two numbers were always going to
 * converge on one.
 */
const toEvenlyDistributedUtilisation = (capacity: Capacity, offeredRps: number): number =>
  capacity.nominalRps > 0 ? offeredRps / capacity.nominalRps : 0;

/**
 * One failure rate for a node that has one per request class, weighted by how much
 * load each request class carries.
 *
 * `NodeState.errorRate` has no request class dimension to key off, so a request class
 * carrying most of the traffic should dominate it — the same weighting
 * `edgeStates` uses for `EdgeState.timeoutRate`, for the same reason. An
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
 * `offeredWeightedErrorRate`, on both halves of `ErrorBreakdown` at once.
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

/**
 * Work waiting rather than being done — in-flight beyond what the node can hold
 * concurrently, capped by the queue the component declares.
 *
 * `Baseline.queueCapacity` says "Bounded queue in front of the component.
 * Overflow → rejection, not infinite wait", and until now nothing read it: the
 * solver reported 57,344 waiting on a store declaring a 1,024-deep queue. A
 * bound nothing enforces is a bound that reads as a promise.
 *
 * **Overflow already rejects, and this comment used to say otherwise.** It
 * deferred rejection to "a second admission-control stage feeding back into
 * `served`", which read as a gap in the model and was not one: `servedFraction`
 * caps served at `effectiveRps × shedAbove`, and `shedAbove` defaults to 1, so
 * every node with a ceiling already refuses what it cannot serve — queue or no
 * queue. That stage would be a no-op, and `tests/solve.test.ts` pins it: a
 * 100,000-deep queue in front of a 1,000-rps service offered 8,000 serves
 * exactly 1,000.
 *
 * So the division of labour is complete rather than half-built. `shedAbove`
 * bounds the SERVED RATE; `queueCapacity` bounds the WAIT, via the drain-time
 * plateau. What a bounded queue would add beyond that is absorbing a burst,
 * and a closed-form steady-state model has no bursts to absorb — against a
 * persistent excess a finite buffer fills and the reject rate settles at
 * λ − μ, which is the number above.
 */
const toQueueDepth = (inFlight: number, settled: LastIterationNode): number => {
  const waiting = Math.max(0, inFlight - settled.concurrencyLimit);
  // An undeclared queue resolves to `Infinity`, so `min(waiting, …)` needs no
  // branch — see `ResolvedCapacity`.
  const bound = settled.replicas === 0 ? 0 : settled.resolved.queueCapacity * settled.replicas;

  return Math.min(waiting, bound);
};

/** What the walk found for this node, which the fixed point alone cannot say. */
interface WalkedFacts {
  /** The worst request class's tail — the one number a node face has room for. */
  latencyMs: number;
  /** That same request class's median. */
  latencyP50Ms: number;
  /** That same request class's attribution, so the parts sum to the whole. */
  latencySplit: LatencySplit | undefined;
  /**
   * Per request class, the chance a request through this node ultimately fails —
   * the node's own base-error-and-shed term combined with what every
   * synchronous downstream call still fails after its retries are spent. Real
   * whether or not any edge declares a retry: at `attempts: 1` the load
   * multiplier is exactly 1, but the residual still equals the failure rate
   * and still flows upward. That is the line that makes cascading failure
   * emergent.
   */
  errorRateByRequestClass: RequestClassRates;
  /** Per request class, `errorRateByRequestClass` split into own and inherited — see `ErrorBreakdown`. */
  errorBreakdownByRequestClass: ReadonlyMap<string, ErrorBreakdown>;
  /**
   * Both tracks per request class, uncollapsed. Occupancy sums over request classes and
   * needs each one's own pair; collapsing to the worst first is what made a
   * slow minority request class charge its wait to all the traffic.
   */
  latencyByRequestClass: RequestClassRates;
  latencyP50ByRequestClass: RequestClassRates;
  contributors: NonNullable<Derivation["contributors"]>;
  /**
   * Whether a ceiling can limit the node. Where none can, the pool is full
   * when the work that the node holds reaches its threads.
   */
  canCeilingBind: boolean;
  /** Whether the walk read the pool of the node as at its limit, with no ceiling on the node. */
  isPoolAtLimit: boolean;
  /** Where the node's thread pool binds: the rate it lets through, and why. */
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

/** `ceiling = threads ÷ (ownWork + callWait + poolWait)`, with the pool wait only where it moves the number. */
const derivePoolCeiling = ({
  rps,
  terms,
  waitedOnEdgeId,
}: NonNullable<WalkedFacts["ceiling"]>): Derivation => {
  const hasPoolWait = terms.poolWaitMeanMs > POOL_WAIT_SHARE * terms.holdingTimeMeanMs;

  return {
    equation: hasPoolWait
      ? "ceiling = threads ÷ (ownWork + callWait + poolWait)"
      : "ceiling = threads ÷ (ownWork + callWait)",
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

/**
 * Little's Law summed over request classes: `L = Σ λ_c W_c`, not `(Σ λ_c) × max_c W_c`.
 *
 * The scalar form paired the TOTAL served rate with the WORST request class's wait,
 * so a slow request class carrying a tenth of the traffic charged its wait to all
 * of it. Identical while one request class exists — a one-term sum is the product —
 * and off by the ratio between the request classes the moment a second one is
 * declared, on the same field the audit just finished correcting for the
 * tail's width.
 */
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
  // Little's Law, L = λW, on the SERVED rate and the MEAN wait.
  //
  // Offered was wrong: a request shed at admission is refused, not held, so it
  // never occupies a worker for the downstream service's full wait. Counting it did — at 8×
  // on the milestone chain the store was offered 48,000 and served 12,000, so
  // the in-flight count read four times what the node was actually holding, and the
  // concurrency ratio that drives `queueing` inherited the same factor.
  //
  // And the p99 was wrong: L = λW is a statement about the mean, and feeding
  // it the walked p99 overstated the in-flight count by the width of the tail — ~4.6×
  // under the model's own assumptions — so `queueing` fired while most
  // workers were demonstrably idle. The mean comes from the same fit
  // everything else uses: the two walked tracks through `toMean`.
  //
  // The wait is the TOTAL one, not the node's own service time, because a
  // worker blocked on a synchronous call downstream is just as unavailable as
  // one doing work.
  const inFlight = getInFlight(
    settled.servedByRequestClass,
    latencyP50ByRequestClass,
    latencyByRequestClass,
  );
  const isPoolBound = canCeilingBind
    ? isPoolAtLimit || (ceiling !== undefined && settled.throughputRps >= ceiling.rps * (1 - 1e-6))
    : settled.concurrencyLimit > 0 && inFlight >= settled.concurrencyLimit;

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
    //
    // This once said the split "needs a second latency field, and nothing reads
    // one yet". It does not. The shed population is already published, and by
    // the field that means it — `shedRate` combines into `nodeErrorRate`, so
    // `errorBreakdown.nodeErrorRate` IS the share refused here, separated from what
    // this node inherited. A store at 4x reports 55% and `nodeErrorRate` carries all
    // of it. A second latency field would report roughly zero for requests that
    // never entered, which is a number with nothing in it.
    latencyP99Ms: latencyMs,
    latencyP50Ms,
    ...(latencySplit ? { latencyP99BreakdownMs: latencySplit } : {}),
    errorRate: getWeightedErrorRate(settled, errorRateByRequestClass),
    errorBreakdown: getWeightedBreakdown(settled, errorBreakdownByRequestClass),
    status: toStatus(settled, isPoolBound),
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
