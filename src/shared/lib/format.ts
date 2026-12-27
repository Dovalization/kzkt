/**
 * How solver numbers get written down, so every surface showing the same value
 * writes it the same way.
 *
 * The same reasoning as `node-geometry`: the board, the inspector and the
 * traffic sweep all print a node's utilisation, and a face reading `>999%`
 * beside a panel reading `409927646082434470000%` is a discrepancy nobody
 * thinks to write a test for.
 */

import {
  APPROXIMATE_SIGN,
  formatErrorRate,
  formatLatency,
  formatRps,
  getRoundedErrorPercent,
} from "kzkt/simulation/figure-format";
import { toPastBreakFigure, toPastBreakShare } from "kzkt/simulation/past-the-break";

import type { Objective } from "kzkt/scenario/scenario";
import type { PastBreakMarks } from "kzkt/simulation/figure-format";

/**
 * Past this, a utilisation is written as a bound rather than a figure.
 *
 * A runaway cycle reaches ratios around 4e18 by the solver's iteration cap, so
 * `Math.round(utilisation * 100)` is twenty-one digits — which overflows the
 * 168-unit node face, and reads as a crash rather than as a number. The digits
 * are also a precision an unsettled solve does not have; `SolveStatus` says as
 * much, and `solve.did-not-converge` says it in words.
 *
 * 999 leaves every ordinary saturation case — 320%, 480% — printing in full.
 */
const MAX_QUOTED_PERCENT = 999;

/**
 * What fraction of what arrived never got served.
 *
 * `offeredRps - throughputRps` over offered. Admission control opens that gap —
 * `shedAbove` rejects past a threshold rather than queueing forever — and this
 * was computed on every solve and displayed on no surface at all until the hover
 * reveal, so a node dropping 40% of its traffic said so nowhere.
 *
 * Here rather than beside either reader, because the
 * reveal and the inspector both print it, and two derivations of one quantity is
 * how they end up disagreeing.
 */
export const getShedShare = (state: { offeredRps: number; throughputRps: number }): number =>
  state.offeredRps > 0 ? Math.max(0, state.offeredRps - state.throughputRps) / state.offeredRps : 0;

/**
 * The share answered, written so that it and `formatErrorRate` of the same rate add to 100%:
 * `98.8%` beside `1.2%`, and `14%` beside `86%`.
 */
export const formatAnsweredRate = (errorRate: number): string => {
  const errorPercent = getRoundedErrorPercent(errorRate);
  const answeredPercent = 100 - errorPercent;
  const hasDecimal = errorPercent < 10;
  return `${hasDecimal ? answeredPercent.toFixed(1) : answeredPercent.toString()}%`;
};

/**
 * Whether a signed delta actually moved the number a user sees.
 *
 * Not a threshold anybody chose. These deltas print through `toFixed(digits)`,
 * so one too small to shift that string would print as `+0 ms` IN RED -- the
 * figure saying nothing changed while the colour said something had.
 *
 * `design-diff` reaches the same answer by a different route -- it rounds both
 * sides at the printed precision and subtracts those, and its comment is the
 * fuller account of why. A counterfactual cannot: `SolveComparison` hands over
 * one signed difference, never the pair it came from.
 */
export const isVisibleChange = (delta: number, digits = 0): boolean =>
  Math.abs(Number(delta.toFixed(digits))) > 0;

/** Capacity, as a percentage — the end of the gauge's track. */
const AT_CAPACITY = 100;

/**
 * A ratio is read to nine decimal places. The solver's float noise sits below that, and it
 * decided which way an exact half rounded: 34,200 / 24,000 is 1.425, and arrives as
 * 1.4249999999999996 at some traffic factors, which printed 142% beside 143%.
 */
const RATIO_PRECISION = 1e9;

/**
 * The same side of a line as the number it is rounded from.
 *
 * `Math.round` alone printed 89.86% as `90%` beside a `shedAbove` tick at 90%,
 * so a node refusing nothing read as one sitting on its threshold — and the
 * tick's whole value is that it stays put while the fill moves past it
 * (`render/graph-layer.ts`). The same at the end of the track: 99.6% is not
 * capacity, and a card that says it is has the user looking for a shed rate
 * that is zero.
 *
 * Both directions rather than a floor, because a floor understates every
 * reading to fix a few: what is wrong is not rounding up, it is rounding ACROSS.
 * A value that has reached the line still prints at or above it.
 */
const keepOnSide = (rounded: number, exact: number, boundary: number): number => {
  if (exact < boundary && rounded >= boundary) return Math.ceil(boundary) - 1;
  if (exact >= boundary && rounded < boundary) return Math.ceil(boundary);

  return rounded;
};

/**
 * A node's utilisation as a percentage. `1` is exactly at capacity, so this
 * reads past 100% routinely and that is the point.
 *
 * A reading beyond the shed limit that would round to the limit's own number takes one
 * decimal, since the card says "shedding >90%" and "90%" beside it would contradict it.
 *
 * `shedAbove` is the component's own, read from the same place the gauge's tick
 * is so the two cannot disagree — and omitted where there is no tick to compare
 * against, which is every caller that is not a node's utilisation.
 */
export const formatUtilisation = (utilisation: number, shedAbove?: number): string => {
  const exact = (Math.round(utilisation * RATIO_PRECISION) / RATIO_PRECISION) * 100;
  const hasShedThreshold = shedAbove !== undefined && shedAbove > 0 && shedAbove < 1;
  const shedLimit = hasShedThreshold ? shedAbove * 100 : undefined;
  const boundaries = shedLimit === undefined ? [AT_CAPACITY] : [shedLimit, AT_CAPACITY];
  const isBeyondShedLimitInWholePercents =
    shedLimit !== undefined && exact > shedLimit && Math.round(exact) === shedLimit;
  if (isBeyondShedLimitInWholePercents) {
    const tenths = Math.max(Math.round(exact * 10) / 10, shedLimit + 0.1);
    return `${tenths.toFixed(1)}%`;
  }
  const percent = boundaries.reduce(
    (rounded, boundary) => keepOnSide(rounded, exact, boundary),
    Math.round(exact),
  );
  // A node that carries traffic is not idle, and "0%" says that it is.
  if (percent === 0 && exact > 0) return "<1%";

  return Number.isFinite(percent) && percent <= MAX_QUOTED_PERCENT
    ? `${percent.toString()}%`
    : `>${String(MAX_QUOTED_PERCENT)}%`;
};

/**
 * A share of the traffic as the percent a user types into a share field, to one decimal.
 *
 * Whole percents turned 0.5% and 3.5% into 1 and 4, so the shares on screen added up to
 * 101% while the solve used the true ones (A23).
 */
export const sharePercent = (share: number): number => Math.round(share * 1000) / 10;

/**
 * A stored share as the percent that a user types in a field, and back, with no rounding. 12
 * significant digits drop the float noise of ×100 and ÷100: 0.07 × 100 is 7.000000000000001.
 */
export const toPercent = (share: number): number => Number((share * 100).toPrecision(12));

export const toShare = (percent: number): number => Number((percent / 100).toPrecision(12));

/**
 * A count of requests, such as a backlog or what a node holds in flight, with the rounding of
 * `formatRps`. The solver's count is a mean, so it keeps its fraction: `0.36` rounded to `0`
 * would say that a busy node holds nothing.
 */
export const formatCount = (count: number): string => formatRps(count);

/**
 * A label as it is shown, which is sentence case.
 *
 * Applied at DISPLAY rather than stored capitalised, because these strings are also keys:
 * `FIGURE_GLYPH` and `BADGE_ICON` are looked up by label, and `buildStatusBadges` compares
 * one against `"queued"` to keep a source from claiming a queue. Capitalising the source
 * would have to change all three in step, and the first one missed fails silently — a
 * figure that simply has no glyph.
 *
 * Here rather than in either caller so the card and the tooltip cannot disagree about how a
 * word is written. Only the FIRST letter, so `hit rate` becomes `Hit rate` rather than
 * `Hit Rate` — these are labels in a sentence, not headings. A percentile keeps the glossary's
 * lower case, `p99`, at the start of a label too.
 */
export const capitaliseLabel = (label: string): string =>
  /^p\d+\b/.test(label) ? label : label.charAt(0).toUpperCase() + label.slice(1);

/** A multiple of the traffic, at most two decimals: `1×`, `2.5×`, `4.25×`. */
export const formatFactor = (factor: number): string =>
  `${factor.toFixed(2).replace(/\.?0+$/, "")}×`;

/**
 * "1 node" / "12 nodes" — the count, and getting it right at one.
 *
 * Both words are given rather than an "s" appended, because English is not the
 * only caller: "1 entry"/"12 entries" and "1 finding"/"12 findings" do not share
 * a rule.
 */
export const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/**
 * Signed and explicit: "+340 ms" reads as a consequence, "340 ms" as a fact.
 *
 * Takes the magnitude already written out, so each delta can use the formatter
 * its unit deserves — a rate goes through `formatRps` and gets `2.4k`, a
 * duration and a percentage do not.
 *
 * The minus is U+2212, not a hyphen: it is the same width as the plus, so a
 * column of deltas does not shift by a pixel depending on its sign.
 */
export const signed = (value: number, magnitude: string): string =>
  `${value >= 0 ? "+" : "−"}${magnitude}`;

/**
 * The common case: a fixed number of decimals and a literal unit. The sign is read from the
 * rounded value, so a change too small to print is `+0.0%`, not `−0.0%`.
 */
export const signedFixed = (value: number, unit: string, digits = 0): string => {
  const rounded = Number(value.toFixed(digits));
  return signed(rounded, `${Math.abs(rounded).toFixed(digits)}${unit}`);
};

/** One word each. `errors` and `uptime` match what the bar says. */
export const SLO_LABEL: Record<Objective["metric"], string> = {
  latencyP95Ms: "p95",
  latencyP99Ms: "p99",
  availability: "uptime",
  errorRate: "errors",
  costUsdPerMonth: "cost",
};

const COMPARISON_SIGN: Record<Objective["comparison"], string> = {
  "<=": "≤",
  ">=": "≥",
};

const COMPARISON_WORDS: Record<Objective["comparison"], string> = {
  "<=": "at most",
  ">=": "at least",
};

/** An objective's target as the mono draws it, and as a screen reader says it. */
export const formatSloTarget = (objective: Objective): { figure: string; spokenFigure: string } => {
  const value = formatSloValue(objective.metric, objective.threshold);

  return {
    figure: `${COMPARISON_SIGN[objective.comparison]} ${value}`,
    spokenFigure: `${COMPARISON_WORDS[objective.comparison]} ${value}`,
  };
};

export const formatSloValue = (metric: Objective["metric"], value: number): string => {
  switch (metric) {
    case "latencyP95Ms":
    case "latencyP99Ms":
      return formatLatency(value);
    case "availability":
    case "errorRate":
      return formatErrorRate(value);
    case "costUsdPerMonth":
      return `$${Math.round(value).toString()}`;
  }
};

/** The words a screen reader says for a figure: "about 800ms" for "≈800ms", and the figure otherwise. */
export const toSpokenFigure = (figure: string): string =>
  figure.startsWith(APPROXIMATE_SIGN) ? `about ${figure.slice(APPROXIMATE_SIGN.length)}` : figure;

/** What the change of a figure between two solves says, with the change in the unit it prints. */
export interface FigureChange {
  shownDelta: number;
  text: string;
}

/** Two figures past the break that round to one figure are the same, never better or worse. */
export const ABOUT_THE_SAME = "about the same";

const isEitherPastBreak = (before: PastBreakMarks, after: PastBreakMarks): boolean =>
  before.isPastBreak === true || after.isPastBreak === true;

const describeRoundedChange = (shownDelta: number, unit: string, digits: number): FigureChange => {
  const cleanDelta = Number(shownDelta.toPrecision(12));
  const text =
    cleanDelta === 0
      ? ABOUT_THE_SAME
      : `${APPROXIMATE_SIGN}${signedFixed(cleanDelta, unit, digits)}`;
  return { shownDelta: cleanDelta, text };
};

type LatencyFigure = PastBreakMarks & { p99Ms: number };
type ErrorFigure = PastBreakMarks & { errorRate: number };

/** A p99's change, in milliseconds. Past the break on either side, between the rounded figures. */
export const describeP99Change = (before: LatencyFigure, after: LatencyFigure): FigureChange => {
  if (isEitherPastBreak(before, after)) {
    const roundedDelta = toPastBreakFigure(after.p99Ms) - toPastBreakFigure(before.p99Ms);
    return describeRoundedChange(roundedDelta, " ms", 0);
  }
  const shownDelta = after.p99Ms - before.p99Ms;
  return { shownDelta, text: signedFixed(shownDelta, " ms") };
};

/** An error share's change, in percentage points. Past the break on either side, between the rounded figures. */
export const describeErrorRateChange = (before: ErrorFigure, after: ErrorFigure): FigureChange => {
  if (isEitherPastBreak(before, after)) {
    const roundedDelta = toPastBreakShare(after.errorRate) - toPastBreakShare(before.errorRate);
    return describeRoundedChange(roundedDelta * 100, "%", 1);
  }
  const shownDelta = (after.errorRate - before.errorRate) * 100;
  return { shownDelta, text: signedFixed(shownDelta, "%", 1) };
};
