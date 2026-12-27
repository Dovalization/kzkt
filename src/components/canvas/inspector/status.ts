import { formatRps } from "kzkt/simulation/figure-format";
import { getRequestClassValue } from "kzkt/simulation/solver/by-request-class";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import { formatUtilisation } from "@/shared/lib/format";

import { rules } from "../registry";

import type { EdgeStatus } from "@/board/edge-cause";
import type { NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { NodeState } from "kzkt/simulation/output";
import type { RequestClass } from "kzkt/simulation/workload";

/** The yellow state is named in its rule file alone, so that its word lives in one place. */
const stormCanStartRule = rules.find((rule) => rule.id === "retry.storm-can-start");
if (stormCanStartRule === undefined) throw new Error("the corpus has no retry.storm-can-start");

/** What the calls on an edge do. */
export const EDGE_STATUS_LABEL: Record<EdgeStatus, string> = {
  "retry-storm": STATUS_LABEL["retry-storm"],
  failing: STATUS_LABEL.failing,
  "storm-can-start": stormCanStartRule.title,
  retrying: "Retrying",
  healthy: STATUS_LABEL.healthy,
};

/**
 * How the inspector says a status out loud. `STATUS_LABEL` of the package is the noun beside a
 * number ("Saturated · 320%"), and this is the verb in a sentence about the future ("the store
 * saturates at 4×").
 */
export const STATUS_VERB: Record<NodeStatus, string> = {
  idle: "goes idle",
  healthy: "stays healthy",
  queueing: "fills its thread pool",
  limited: "reaches its rate limit",
  saturated: "saturates",
  shedding: "starts shedding",
  down: "goes down",
  failing: "starts failing",
  unconverged: "never settles",
  "retry-storm": "falls into a retry storm",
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
