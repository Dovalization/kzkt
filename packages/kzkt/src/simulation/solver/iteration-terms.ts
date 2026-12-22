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
  /** The node is offered more than its shed threshold admits, so it refuses work. */
  isPastShedThreshold: boolean;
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

  // The fleet this node is actually running, which is its declared `replicas`
  // unless a policy grew it — sized against the CONFORMING load, then divided into by
  // SERVED, because a scaler answers what gets past the rate limit and a queue is filled
  // by what gets in.
  const running = entry ? getCapacityAt(entry, conformingTotal) : undefined;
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
  const stretchFactor = entry
    ? getCachedStretchFactor(
        entry.stretchFactorByUtilisation,
        entry.resolved,
        utilisation,
        entry.hasMeasuredServiceTime,
      )
    : 1;

  // `getScaledReplicas` rather than `node.replicas`, or a grown fleet would drain a fleet-sized
  // backlog through a queue sized for the floor.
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

  const isQueueFull =
    running !== undefined && running.effectiveRps > 0 && chargedOffered >= running.effectiveRps;

  const isPastShedThreshold =
    entry !== undefined &&
    running !== undefined &&
    running.effectiveRps > 0 &&
    chargedOffered > running.effectiveRps * entry.resolved.shedAbove;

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
    isPastShedThreshold,
    serviceRps,
    threads: (entry?.resolved.concurrency ?? 0) * replicasRunning,
    shedRate,
    nodeErrorRate,
    ...(byRequestClass && { byRequestClass }),
  };
  iteration.nodeTerms.set(nodeId, terms);
  return terms;
};
