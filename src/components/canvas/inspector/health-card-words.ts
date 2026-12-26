import { formatErrorRateOf } from "kzkt/simulation/figure-format";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import {
  describeErrorRateChange,
  formatFactor,
  formatUtilisation,
  isVisibleChange,
  signedFixed,
} from "@/shared/lib/format";

import type { NodeStatus } from "kzkt/primitives";
import type { NodeImpact } from "kzkt/simulation/solve-diff";
import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** What one row of the If it goes down panel says about a node that a stop takes with it. */
export interface ImpactOutcome {
  /** The status the node ends in. */
  status: NodeStatus;
  /** The status it had before, only when that was not healthy. */
  fromStatus: NodeStatus | undefined;
  /** The error rate it ends at, only when its errors rose: "100%". */
  errors: string | undefined;
  /** The full change, for a screen reader. */
  name: string;
}

/** A status that a node gives way into. A node in the other two still copes. */
/** A failing node takes its errors from what it calls, so the limit it meets is that node's. */
type GivingWayStatus = Exclude<NodeStatus, "idle" | "healthy" | "failing">;

/**
 * The limit that a node reaches where it gives way, cause first. The phrase is the same whether the
 * node reaches it at a higher traffic or reaches it already. A node that sheds names the load where
 * it starts to refuse, which is its component's.
 */
const HEADROOM_CAUSE: Record<Exclude<GivingWayStatus, "shedding">, string> = {
  queueing: STATUS_LABEL.queueing.toLowerCase(),
  limited: "rate limit",
  saturated: "capacity",
  down: "no replicas running",
  unconverged: "a load that never settles",
  "retry-storm": "a retry storm",
};

export const formatHeadroomCause = (status: NodeStatus, shedAbove?: number): string | undefined => {
  const isAtNoLimitOfItsOwn = status === "idle" || status === "healthy" || status === "failing";
  if (isAtNoLimitOfItsOwn) return undefined;
  if (status === "shedding") return `refuses above ${formatUtilisation(shedAbove ?? 1)}`;
  return HEADROOM_CAUSE[status];
};

export const formatTakenCaption = (count: number): string =>
  count === 1 ? "node goes down with it" : "nodes go down with it";

export const formatTakenName = (count: number): string =>
  `If it goes down, ${String(count)} ${formatTakenCaption(count)}`;

/** The full change of a node, as a screen reader says it: "Orders: Healthy to Down, +100.0% errors". */
const formatImpactName = (label: string, impact: NodeImpact): string => {
  const errorChange = signedFixed(impact.errorRate * 100, "% errors", 1);
  if (!impact.status) return `${label}: ${errorChange}`;

  const { from, to } = impact.status;
  return `${label}: ${STATUS_LABEL[from]} to ${STATUS_LABEL[to]}, ${errorChange}`;
};

export const describeImpactOutcome = (label: string, impact: NodeImpact): ImpactOutcome => {
  const before = { ...impact.after, errorRate: impact.after.errorRate - impact.errorRate };
  const errorChange = describeErrorRateChange(before, impact.after);
  const hasErrorsRisen = errorChange.shownDelta > 0 && isVisibleChange(errorChange.shownDelta, 1);
  const from = impact.status?.from;

  return {
    status: impact.after.status,
    fromStatus: from === "healthy" ? undefined : from,
    errors: hasErrorsRisen ? formatErrorRateOf(impact.after, impact.after.errorRate) : undefined,
    name: formatImpactName(label, impact),
  };
};

const FIRST_LIMIT: Partial<Record<NodeStatus, string>> = {
  queueing: "The thread pool is full",
  limited: "The rate limit is reached",
};

/** Why the node gives way where it does, when the limit is not its utilisation. */
export const formatHeadroomFooter = (point: BreakingPoint): string | undefined => {
  const limit = FIRST_LIMIT[point.status];
  return limit && `${limit} first, at ${formatUtilisation(point.utilisation)} utilisation.`;
};

export const formatPastCeilingFooter = (ceilingFactor: number): string =>
  `Tested up to ${formatFactor(ceilingFactor)} and it reached no limit.`;

export const DOWN_LINE = "No request gets a response, so there is no utilisation to show.";
export const DOWN_HEADROOM_LINE = "No request gets a response, so there is no headroom to measure.";

/** The count of the If it goes down heading, with its noun, and the verb after it. */
export const formatTakenHeading = (count: number): { counted: string; verb: string } => ({
  counted: count === 1 ? "node" : "nodes",
  verb: count === 1 ? "goes down" : "go down",
});
