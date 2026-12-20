import {
  formatErrorRate,
  formatFactor,
  formatRps,
  isVisibleChange,
  signedFixed,
} from "@/shared/lib/format";

import { STATUS_LABEL } from "./status";

import type { NodeStatus } from "kzkt/primitives";
import type { NodeImpact } from "kzkt/simulation/solve-diff";
import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** What one row of the If this dies panel says about a node that a stop takes with it. */
export interface ImpactOutcome {
  /** The status the node ends in. */
  status: NodeStatus;
  /** The status it had before, only when that was not healthy. */
  fromStatus: NodeStatus | undefined;
  /** The error rate it ends at, only when its errors rose: "100% errors". */
  errors: string | undefined;
  /** The full change, for a screen reader. */
  name: string;
}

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

/** The full change of a node, as a screen reader says it: "Orders: Healthy to Down, +100.0% errors". */
const formatImpactName = (label: string, impact: NodeImpact): string => {
  const errorChange = signedFixed(impact.errorRate * 100, "% errors", 1);
  if (!impact.status) return `${label}: ${errorChange}`;

  const { from, to } = impact.status;
  return `${label}: ${STATUS_LABEL[from]} to ${STATUS_LABEL[to]}, ${errorChange}`;
};

export const describeImpactOutcome = (label: string, impact: NodeImpact): ImpactOutcome => {
  const hasErrorsRisen = impact.errorRate > 0 && isVisibleChange(impact.errorRate * 100, 1);
  const from = impact.status?.from;

  return {
    status: impact.after.status,
    fromStatus: from === "healthy" ? undefined : from,
    errors: hasErrorsRisen ? `${formatErrorRate(impact.after.errorRate)} errors` : undefined,
    name: formatImpactName(label, impact),
  };
};
