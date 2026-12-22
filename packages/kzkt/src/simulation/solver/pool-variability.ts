import { getContendedShare, getServiceVariability } from "./node";

import type { DesignIndexEntry } from "./design-index";
import type { Edge } from "kzkt/design/design";

/** The variability of exponential work, which the closed network is exact for. */
export const EXPONENTIAL_VARIABILITY_RATIO = 1;

interface CalledNodes {
  nodes: ReadonlyMap<string, DesignIndexEntry>;
  awaitedEdges: ReadonlyMap<string, readonly Edge[]>;
  /** Each node after every node it waits on. */
  calleesFirst: readonly string[];
}

/** Whether every request of the caller makes this call, and makes it once. */
const isMadeOnceByEveryRequest = (edge: Edge): boolean =>
  edge.carries === undefined &&
  edge.retry === undefined &&
  edge.fanout === 1 &&
  (edge.trafficShare ?? 1) === 1;

/**
 * How much the requests at the servers of each pool vary, against exponential work: the mean of
 * `Ca²` and `Cs²`. `Cs²` is the spread of the node's own work. The arrivals at the servers are the
 * returns from the calls, so `Ca²` is the largest spread of a call that the node waits on.
 *
 * It is 1 unless the spread of the own work is measured and below exponential. A call that some
 * requests do not make, or can make again, or that waits on such a call, counts as exponential.
 * MODEL.md §1.7.
 */
export const getPoolVariabilityRatios = ({
  nodes,
  awaitedEdges,
  calleesFirst,
}: CalledNodes): Map<string, number> => {
  const answers = new Map<string, number>();
  const pools = new Map<string, number>();
  calleesFirst.forEach((nodeId) => {
    const entry = nodes.get(nodeId);
    if (!entry?.hasMeasuredServiceTime) return;

    const ownWork = getServiceVariability(entry.resolved.serviceTimeMs, true);
    const calls = (awaitedEdges.get(nodeId) ?? []).map((edge) =>
      isMadeOnceByEveryRequest(edge)
        ? (answers.get(edge.to.nodeId) ?? EXPONENTIAL_VARIABILITY_RATIO)
        : EXPONENTIAL_VARIABILITY_RATIO,
    );
    const isOwnWorkPartlyOffServer = getContendedShare(entry.resolved) < 1;
    const arrivals = Math.max(
      ...calls,
      calls.length === 0 || isOwnWorkPartlyOffServer ? ownWork : 0,
    );
    answers.set(nodeId, Math.max(ownWork, ...calls));
    if (ownWork < EXPONENTIAL_VARIABILITY_RATIO) {
      pools.set(nodeId, Math.min(EXPONENTIAL_VARIABILITY_RATIO, (arrivals + ownWork) / 2));
    }
  });
  return pools;
};
