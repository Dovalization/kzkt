import { getRequestClassValue } from "kzkt/simulation/solver/by-request-class";

import { formatRps, formatUtilisation } from "@/shared/lib/format";

import type { EdgeStatus } from "@/board/edge-cause";
import type { NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { NodeState } from "kzkt/simulation/output";
import type { RequestClass } from "kzkt/simulation/workload";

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

/** A node on a loop whose load never settles, which the board writes as "never settles". */
export const NEVER_SETTLES_LABEL = "Never settles";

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

export interface ClassAboveItsLimit {
  label: string;
  /** What arrives over what the limit lets in, as the bar reads a rate: "420 / 200 rps". */
  reading: string;
}

/** The request classes that arrive faster than their own limit, in the workload's order. */
export const findClassesAboveTheirLimit = (
  rateLimitRps: NodeInstance["rateLimitRps"],
  byRequestClass: NodeState["byRequestClass"],
  requestClasses: readonly RequestClass[],
): ClassAboveItsLimit[] => {
  if (rateLimitRps === undefined || typeof rateLimitRps === "number") return [];
  return requestClasses.flatMap((requestClass) => {
    const limitRps = getRequestClassValue(rateLimitRps, requestClass.id);
    const offeredRps = byRequestClass?.[requestClass.id]?.offeredRps ?? 0;
    if (limitRps === undefined || offeredRps <= limitRps) return [];
    return [
      {
        label: requestClass.label,
        reading: `${formatRps(offeredRps)} / ${formatRps(limitRps)} rps`,
      },
    ];
  });
};

/** Where a node with a stated rate limit starts to refuse. */
export const describeRateLimit = (
  rateLimitRps: NonNullable<NodeInstance["rateLimitRps"]>,
): string =>
  typeof rateLimitRps === "number"
    ? `Refuses above its rate limit of ${formatRps(rateLimitRps)} rps.`
    : "Refuses above its rate limit for each request.";
