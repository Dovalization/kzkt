import { getRatesAt, isByRequestClassWrapped, sumRpsAt } from "./by-request-class";
import {
  getCapacityAt,
  getChargedRpsAt,
  getConformingRates,
  getQueuedServiceRatioAt,
  sumConformingRpsAt,
} from "./design-index";
import { combineErrorRates } from "./edge";
import { getShallowBuffer } from "./finite-queue";
import { getCachedStretchFactor, getScaledReplicas } from "./node";

import type { DesignIndexEntry } from "./design-index";
import type { IterationWalk } from "./walk";

/**
 * What a node is this iteration, before any request class is asked about: how congested
 * its queue is, how long that queue takes to drain, whether it is full, and
 * what share of arrivals it fails on its own account.
 *
 * None of it depends on the request class. The operating point is set by the node's
 * TOTAL served and offered load, and every term here is a function of that
 * total and of the fleet — so deriving them inside the per request class walk did the
 * same work once per request class, which was a quarter of the solve on a two-request-class
 * workload. scope-solver-performance
 */
export interface NodeIterationTerms {
  entry: DesignIndexEntry | undefined;
  stretchFactor: number;
  drainMs: number;
  /** The drain time of each place above the servers of a node with a shallow buffer: its threads and its queue. */
  bufferDrainMs: number;
  /** Every place is full: the queue at the node's capacity, or the thread pool at its ceiling. */
  isFull: boolean;
  /** The rate a full node works at: its fleet's capacity, or its ceiling where that is lower. */
  serviceRps: number;
  /** The thread pool across the running fleet. `0` is a component with no pool. */
  threads: number;
  /** The share of offered requests the node refuses at its door. */
  shedRate: number;
  nodeErrorRate: number;
  /**
   * The same two shares for each request class, on a node whose rate limit is stated for each
   * class: its refusals land on the classes that caused them. Absent where every class is
   * refused in the same share, and there the node's own figures are exact.
   */
  byRequestClass?: ReadonlyMap<string, { shedShare: number; nodeErrorRate: number }>;
}

/** The share of this class's requests that the node refuses. */
export const getShedRateFor = (terms: NodeIterationTerms, requestClassId: string): number =>
  terms.byRequestClass?.get(requestClassId)?.shedShare ?? terms.shedRate;

/** The share of this class's requests that fail at the node itself. */
export const getNodeErrorRateFor = (terms: NodeIterationTerms, requestClassId: string): number =>
  terms.byRequestClass?.get(requestClassId)?.nodeErrorRate ?? terms.nodeErrorRate;

export const getNodeIterationTerms = (
  iteration: IterationWalk,
  nodeId: string,
): NodeIterationTerms => {
  const cached = iteration.nodeTerms.get(nodeId);
  if (cached) return cached;

  const { designIndex, offered, served } = iteration;
  const entry = designIndex.nodes.get(nodeId);
  const offeredTotal = sumRpsAt(nodeId, offered);
  const servedTotal = sumRpsAt(nodeId, served);
  const conformingTotal = sumConformingRpsAt(entry, nodeId, offered);

  // The SERVED rate sets the operating point, not the offered one. A shedder
  // refuses work before saturation precisely so the requests it accepts see a
  // bounded queue — `getThroughputShare`'s own rationale — and dividing offered by
  // capacity here meant the survivors were charged the full clamp anyway, as
  // if the admission control they paid for did nothing. Served can never
  // exceed `effectiveRps × shedAbove`, so the congestion a shedding node shows
  // plateaus at its own declared threshold with no extra clamp: 10× for a 0.9,
  // 20× for a 0.95, and the old behaviour exactly for a `shedAbove: 1` node,
  // whose served rate runs all the way to capacity.
  // The fleet this node is actually running, which is its declared `replicas`
  // unless a policy grew it — sized against the CONFORMING load, then divided into by
  // SERVED, because a scaler answers what gets past the rate limit and a queue is filled
  // by what gets in.
  const running = entry ? getCapacityAt(entry, conformingTotal) : undefined;
  // Charged, because `effectiveRps` counts read-equivalents and a write costs
  // several of them — the same conversion `getThroughputShare` and the face apply,
  // read from the one place that computes it. Uncharged, a store the board
  // showed at 300% queued as if it were at 75%.
  // scope-simulation-audit N1.
  const chargedServed = entry
    ? getChargedRpsAt(
        entry,
        getRatesAt(nodeId, served),
        designIndex.writeRequestClassIds,
        conformingTotal,
      )
    : servedTotal;
  // Conforming, because a rate limit refuses at its door and what it refuses never queues.
  const chargedOffered = entry
    ? getChargedRpsAt(
        entry,
        getConformingRates(entry, getRatesAt(nodeId, offered)),
        designIndex.writeRequestClassIds,
        conformingTotal,
      )
    : offeredTotal;
  const utilisation =
    running && running.effectiveRps > 0 ? chargedServed / running.effectiveRps : 0;
  // Both quantiles inflate by the same congestion factor. It is a MEAN ratio —
  // Kingman describes the mean wait — and applying it to a quantile is exact
  // only for M/M/1, where every quantile of an exponential sojourn stretches
  // by 1/(1−ρ). Everywhere else it is an approximation whose error was
  // measured rather than assumed, and the mechanism differs by regime.
  //
  // **At one server the distribution widens under load** — the p99 inflates
  // more than the mean — so for a service tighter than exponential this
  // UNDERSTATES the p99 (−22% at ρ = 0.9 on a 3.75 ratio). The `Cs²` floor in
  // `getServiceVariability` is what keeps the corpus safe there: an unmeasured
  // tail runs at exponential, where the quantiles inflate alike.
  //
  // **At the width the registry declares the wait is a near-constant additive
  // shift**, shared by every quantile, so the distribution NARROWS relatively:
  // the p50 inflates more than the mean and the p99 less. The mean factor then
  // overstates the p99 by up to 26% at ρ ≥ 0.9 (40% on `vector-store` at 15
  // servers, the narrowest) and understates the p50 by up to 14% — a number
  // in the model known to err in the unsafe direction. Both are recorded in
  // MODEL §2.3 with the simulation, and the quantile-of-sum form
  // that is right in both regimes is listed there as an opportunity. A plain
  // additive wait is not it: at one server it understates the p99 by 3.4×.
  //
  // What this replaced was not close. `1 / (1 − ρ)` is the single-server case,
  // and every component here holds 15 to 200 requests at once, so its p99
  // error on the same simulations ran **+96% to +1920%** — a factor of ten at
  // ρ = 0.9 on an app server. scope-queueing-discipline
  const stretchFactor = entry
    ? getCachedStretchFactor(
        entry.stretchFactorByUtilisation,
        entry.resolved,
        utilisation,
        entry.hasMeasuredServiceTime,
      )
    : 1;

  // A bounded queue cannot hold more wait than its own drain time. At the
  // ceiling, a request's worst case is the whole declared queue ahead of it,
  // which drains at the rate the machine holding it serves: `queueCapacity ×
  // replicas ÷ nominalRps`, which is `queueCapacity ÷ replicaCapacityRps`. So the
  // latency plateau past saturation is a number the contributor stated rather
  // than the arbitrary end of the 1/(1−ρ) clamp — and identical latency at
  // 133% and 533% is what a bounded queue actually does: past full, latency
  // saturates and what grows is loss. An undeclared queue resolves to
  // `Infinity` and keeps the clamp as its only ceiling. `getScaledReplicas`
  // rather than `node.replicas`, or a grown fleet would drain a fleet-sized
  // backlog through a queue sized for the floor.
  //
  // **`nominalRps` and not `effectiveRps`, which is the fleet's REACHABLE
  // rate.** A queue is per replica, so twice the machines is twice the queue
  // and the same drain time — and that cancellation only holds against the
  // fleet's own throughput. Skew reduces what the fleet can reach without
  // slowing the box a hot shard sits on, so dividing by `effectiveRps` made
  // adding replicas lengthen the plateau: `feed.read-path`'s `posts` read
  // 169.5ms at 8× where one replica's queue drains in 103.3ms.
  // scope-simulation-audit N5
  //
  // The slots drain at a rate stated in reads, and a queue of commits is not a
  // queue of reads: `getQueuedServiceRatioAt` is how much longer the average
  // request in one machine's queue takes. Only the DURATION of a write reaches
  // the drain — the replication charge that `chargedServed` carries is about
  // how full the fleet is, and a wall clock on one machine does not run faster
  // or slower for the copies the other machines apply.
  const replicasRunning = entry
    ? getScaledReplicas(entry.node, entry.resolved, conformingTotal)
    : 0;
  const shallowBuffer = entry ? getShallowBuffer(entry.resolved) : undefined;
  const queueSlots =
    replicasRunning > 0 ? (entry?.resolved.queueCapacity ?? 0) * replicasRunning : 0;
  const bufferSlots =
    shallowBuffer && replicasRunning > 0 ? shallowBuffer.bufferCount * replicasRunning : queueSlots;
  const queuedRatio = entry
    ? getQueuedServiceRatioAt(
        entry,
        getRatesAt(nodeId, served),
        designIndex.writeRequestClassIds,
        conformingTotal,
      )
    : 1;
  const ceiling = iteration.ceilings.get(nodeId);
  const serviceRps = Math.min(running?.nominalRps ?? 0, ceiling ?? Infinity);
  const drainMs = serviceRps > 0 ? ((queueSlots * queuedRatio) / serviceRps) * 1000 : Infinity;
  const bufferDrainMs =
    serviceRps > 0 ? ((bufferSlots * queuedRatio) / serviceRps) * 1000 : Infinity;

  /*
   * A full queue is STATED here rather than left to emerge, and it has to be.
   *
   * This was `min(service × stretchFactor, service + drainMs)`, which reached the
   * drain time only because `1 / (1 − ρ)` ran away to 66× and the `min` then
   * had to pick the queue. A parallel server's congestion does not run away —
   * 36 servers at the shed threshold inflate by 1.12 — so the same `min` picked
   * the congestion branch and reported a node at 323% offered load as 20ms,
   * two milliseconds above its unloaded p99, while it shed seven requests in
   * ten. The old expression was carrying a claim it could no longer make.
   *
   * `stretchFactor` cannot say a queue is full, and not by oversight: it runs on
   * the SERVED rate, which `shedAbove` holds below one by construction, so a
   * node at any overload reports the utilisation of the traffic it let in.
   *
   * **What it reads instead is capacity, not the shed threshold.** Reading
   * "anything is being refused" was the first repair and it over-generalised:
   * every component here sheds between 90% and 99%, and `shedAbove` is defined
   * as the utilisation at which a component "begins shedding RATHER THAN
   * queueing" — the admitted traffic is exactly what the shedder is protecting.
   * So the branch fired while the queue was being held short on purpose, and
   * every scenario stepped two to six times at a one-percent refusal, a
   * thousandfold on the stream, whose queue holds a million. This is the
   * M/M/c/K reading: below capacity a wide bounded queue almost never fills and
   * Erlang-C is the wait; at capacity it fills and every admitted request waits
   * the whole of it. scope-simulation-audit §2.
   *
   * An undeclared queue has no drain time to plateau at, and there the served
   * utilisation IS the answer: the accepted requests' wait is bounded by
   * `shedAbove` and nothing else, which is what `bounds the survivors' latency`
   * pins.
   */
  const isQueueFull =
    running !== undefined && running.effectiveRps > 0 && chargedOffered >= running.effectiveRps;

  const shedRate = offeredTotal > 0 ? Math.max(0, offeredTotal - servedTotal) / offeredTotal : 0;
  const baseErrorRate = entry?.resolved.baseErrorRate ?? 0;
  const nodeErrorRate = combineErrorRates(baseErrorRate, shedRate);
  const rateLimitRps = entry?.node.rateLimitRps;
  const servedRates = getRatesAt(nodeId, served);
  const byRequestClass =
    rateLimitRps !== undefined && isByRequestClassWrapped(rateLimitRps)
      ? new Map(
          [...getRatesAt(nodeId, offered)].map(([requestClassId, offeredRate]) => {
            const servedRate = servedRates.get(requestClassId) ?? 0;
            const classShedShare =
              offeredRate > 0 ? Math.max(0, offeredRate - servedRate) / offeredRate : 0;
            return [
              requestClassId,
              {
                shedShare: classShedShare,
                nodeErrorRate: combineErrorRates(baseErrorRate, classShedShare),
              },
            ] as const;
          }),
        )
      : undefined;

  const terms: NodeIterationTerms = {
    entry,
    stretchFactor,
    drainMs,
    bufferDrainMs,
    isFull: isQueueFull || ceiling !== undefined,
    serviceRps,
    threads: (entry?.resolved.concurrency ?? 0) * replicasRunning,
    shedRate,
    nodeErrorRate,
    ...(byRequestClass && { byRequestClass }),
  };
  iteration.nodeTerms.set(nodeId, terms);
  return terms;
};
