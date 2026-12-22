import { formatRps, formatUtilisation } from "@/shared/lib/format";

import type { EdgeStatus } from "@/board/edge-cause";
import type { NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";

/**
 * How the inspector says a status out loud.
 *
 * `NodeStatus` is one word for what a node is doing, and a panel needs it in
 * one of two grammatical positions — as a noun beside a number ("Saturated ·
 * 320%") or as a verb in a sentence about the future ("the store saturates at
 * 4×"). Both are keyed on the enum rather than written as a switch, so adding a
 * seventh status fails to compile here rather than rendering `undefined`.
 */
export const STATUS_LABEL: Record<NodeStatus, string> = {
  idle: "No traffic",
  healthy: "Healthy",
  queueing: "Pool exhausted",
  limited: "Rate limited",
  saturated: "Saturated",
  shedding: "Shedding",
  down: "Down",
};

/** A quiet status with errors, which the board writes as "failing" (`formatStatusWord`). */
export const FAILING_LABEL = "Failing";

/** What the calls on an edge do. */
export const EDGE_STATUS_LABEL: Record<EdgeStatus, string> = {
  failing: FAILING_LABEL,
  retrying: "Retrying",
  healthy: STATUS_LABEL.healthy,
};

export const STATUS_VERB: Record<NodeStatus, string> = {
  idle: "goes idle",
  healthy: "stays healthy",
  queueing: "exhausts its thread pool",
  limited: "reaches its rate limit",
  saturated: "saturates",
  shedding: "starts shedding",
  down: "goes down",
};

/**
 * A node's utilisation, as a figure that cannot read as a grade.
 *
 * "Healthy 65%" read as 65% healthy (A79). "65% utilisation" says what the number is,
 * beside the word that says what the node is doing. `shedAbove` keeps the figure
 * on its own side of the component's threshold, as `formatUtilisation` does.
 */
export const formatUtilisationReading = (utilisation: number, shedAbove?: number): string =>
  `${formatUtilisation(utilisation, shedAbove)} utilisation`;

/** Where a node with a stated rate limit starts to refuse. */
export const describeRateLimit = (
  rateLimitRps: NonNullable<NodeInstance["rateLimitRps"]>,
): string =>
  typeof rateLimitRps === "number"
    ? `Refuses above its rate limit of ${formatRps(rateLimitRps)} rps.`
    : "Refuses above its rate limit for each request class.";
