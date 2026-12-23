import { getShedShare } from "@/shared/lib/format";

import type { NodeStatus } from "kzkt/primitives";
import type { SolveResult } from "kzkt/simulation/output";

export interface MovedLimit {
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
    return isRefusing && isNews ? [{ nodeId, refusedShare }] : [];
  });
