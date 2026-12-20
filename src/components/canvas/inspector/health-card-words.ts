import { formatFactor, formatRps } from "@/shared/lib/format";

import { STATUS_LABEL, STATUS_VERB } from "./status";

import type { NodeStatus } from "kzkt/primitives";
import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** What the node does at the headroom figure: "then starts shedding". */
export const formatThenCaption = (status: NodeStatus): string => `then ${STATUS_VERB[status]}`;

/** What a node that fails at today's traffic already does: "already shedding". */
export const formatAlreadyCaption = (status: NodeStatus): string =>
  status === "queueing"
    ? "pool already exhausted"
    : `already ${STATUS_LABEL[status].toLowerCase()}`;

/** The traffic that reaches the node in the solve at its headroom figure. */
export const formatReachingTraffic = (point: BreakingPoint): string =>
  `${formatRps(point.offeredRps)} rps reach it at ${formatFactor(point.atTrafficFactor)}`;

export const formatTakenCaption = (count: number): string =>
  count === 1 ? "goes down with it" : "go down with it";

export const formatTakenName = (count: number): string =>
  `If this dies, takes ${String(count)} with it`;
