import { getShedShare } from "@/shared/lib/format";

import type { NodeStatus } from "kzkt/primitives";
import type { PastBreakMarks } from "kzkt/simulation/figure-format";
import type { SolveResult } from "kzkt/simulation/output";

export interface MovedLimit extends PastBreakMarks {
  nodeId: string;
  /** The share of the requests to it that it refuses after the change. */
  refusedShare: number;
}

/** The statuses of a node that refuses requests, for whichever of its limits. */
const LIMIT_STATUSES: ReadonlySet<NodeStatus> = new Set([
  "saturated",
  "shedding",
  "queueing",
  "limited",
]);

/** Below this, the share prints as nothing refused. */
const SMALLEST_SHOWN_SHARE = 0.0005;

/**
 * Of the nodes that refuse requests, the one most past its capacity. A node that waits on a full
 * one refuses requests too, and is less full than the node it waits on.
 */
export const findWorstLimit = (result: SolveResult): string | undefined => {
  const refusing = Object.entries(result.nodes).flatMap(([nodeId, node]) => {
    const isRefusing =
      LIMIT_STATUSES.has(node.status) && getShedShare(node) >= SMALLEST_SHOWN_SHARE;
    return isRefusing ? [{ nodeId, utilisation: node.utilisation }] : [];
  });
  return refusing.sort((first, second) => second.utilisation - first.utilisation)[0]?.nodeId;
};

/**
 * The nodes that refuse requests after a change and did not before it, and the changed nodes that
 * still do. More capacity in one place lets more load through to the next, so a change can clear
 * what a rule reports and only move the limit.
 */
export const findMovedLimits = (
  before: SolveResult,
  after: SolveResult,
  changedNodeIds: ReadonlySet<string>,
): readonly MovedLimit[] =>
  Object.entries(after.nodes).flatMap(([nodeId, node]) => {
    const wasAtLimit = LIMIT_STATUSES.has(before.nodes[nodeId]?.status ?? "idle");
    const isNews = !wasAtLimit || changedNodeIds.has(nodeId);
    const refusedShare = getShedShare(node);
    const isRefusing = LIMIT_STATUSES.has(node.status) && refusedShare >= SMALLEST_SHOWN_SHARE;
    const marks = node.isPastBreak ? { isPastBreak: true as const } : {};
    return isRefusing && isNews ? [{ nodeId, refusedShare, ...marks }] : [];
  });
