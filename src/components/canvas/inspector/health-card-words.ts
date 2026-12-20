import {
  type BreakingPoint,
  type HeadroomRange,
  TRAFFIC_STEP,
} from "kzkt/simulation/traffic-sweep";

import { formatFactor, formatRps } from "@/shared/lib/format";

import { STATUS_LABEL, STATUS_VERB } from "./status";

import type { NodeStatus } from "kzkt/primitives";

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

/**
 * The figure of a running ladder in a cell. "between 4× and 6×" is too wide for one, so it is
 * "4–6×". Every other figure of a run fits as it is.
 */
export const toCellRangeFigure = (range: HeadroomRange, figure: string): string => {
  const { lowerFactor, upperFactor } = range;
  const isOpenRange =
    upperFactor !== undefined && lowerFactor > 0 && upperFactor - lowerFactor > TRAFFIC_STEP;
  if (!isOpenRange) return figure;
  return `${formatFactor(lowerFactor).replace("×", "")}–${formatFactor(upperFactor)}`;
};

/**
 * What the finished rungs of a run prove, as the cell's caption: "Holds at 2×", "Not at 4×",
 * "Holds at 4×, not at 6×". The sentence of the run says "still trying higher" as well, and keeps
 * those words as the cell's name and hover text.
 */
export const toCellRangeCaption = (range: HeadroomRange): string | undefined => {
  const { lowerFactor, upperFactor } = range;
  if (upperFactor === undefined) {
    return lowerFactor > 0 ? `Holds at ${formatFactor(lowerFactor)}` : undefined;
  }
  if (lowerFactor === 0) return `Not at ${formatFactor(upperFactor)}`;
  return `Holds at ${formatFactor(lowerFactor)}, not at ${formatFactor(upperFactor)}`;
};

/** A run with no finished rung yet, where the cell shows the rungs it is trying. */
export const hasNoFinishedRung = (range: HeadroomRange): boolean =>
  range.lowerFactor === 0 && range.upperFactor === undefined;
