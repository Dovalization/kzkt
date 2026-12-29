import { toMeterFigure, toPastBreakFigure, toPastBreakShare } from "./past-the-break";

/**
 * How a system figure is written, so the board and a report of the command line write one value
 * in one way.
 */

const MILLISECONDS = { scale: 1, suffix: "ms" } as const;

/**
 * Largest first.
 *
 * Durations printed in milliseconds whatever their size while rates scaled to
 * `k` and `M` was an inconsistency this file exists to prevent: a held
 * connection reported `909220ms`, which is fifteen minutes written so that
 * nobody reads it as fifteen minutes. The component whose ceiling is
 * connections made it unmissable, but it was always true of a saturated queue.
 */
const DURATION_UNITS = [
  { scale: 3_600_000, suffix: "h" },
  { scale: 60_000, suffix: "min" },
  { scale: 1_000, suffix: "s" },
  MILLISECONDS,
] as const;

type DurationUnit = (typeof DURATION_UNITS)[number];

/**
 * The duration at the precision it is printed in one unit: a tenth below a hundred
 * milliseconds and below ten of any larger unit, whole otherwise. The precision is read
 * from the rounded value, so a value that rounds up to ten prints whole. A tenth of zero
 * prints no decimal, so 15.0 ms reads as `15ms`.
 */
const getPrintedDuration = (ms: number, unit: DurationUnit) => {
  const scaled = ms / unit.scale;
  const roundedToTenth = Math.round(scaled * 10) / 10;
  const hasDecimal = Math.abs(roundedToTenth) < (unit === MILLISECONDS ? 100 : 10);

  return { value: hasDecimal ? roundedToTenth : Math.round(scaled) };
};

/**
 * The largest unit that the duration reaches once it is rounded in the unit below.
 * 999.6 ms prints as `1s`, not as `1000ms`, and 59.7 s prints as `1min`.
 */
const pickDurationUnit = (ms: number): DurationUnit =>
  [...DURATION_UNITS]
    .reverse()
    .reduce<DurationUnit>(
      (smaller, larger) =>
        Math.abs(getPrintedDuration(ms, smaller).value * smaller.scale) >= larger.scale
          ? larger
          : smaller,
      MILLISECONDS,
    );

/**
 * A duration reduced to the unit a user can hold, and the precision it is
 * worth at that unit.
 *
 * One place rather than two because `formatLatency` and `getRoundedLatencyMs` have
 * to agree exactly: the second exists so a delta row can ask "did this change"
 * at the precision the two sides are PRINTED at, and a display that rounds
 * 909220 to `15min` while the comparison still sees the full number would
 * report a change nobody can see — the failure its own doc comment warns about,
 * arrived at from the other side.
 */
const getScaledLatency = (ms: number) => {
  const unit = pickDurationUnit(ms);
  return { unit, ...getPrintedDuration(ms, unit) };
};

/**
 * `formatLatency`'s rounding, as a number of milliseconds rather than a string.
 *
 * Exists so a caller comparing two latencies — `design-diff`'s delta row — can
 * decide "did this change" at the same precision the two sides are printed
 * at. Comparing raw, unrounded solves against a separately-tuned threshold let
 * a panel print "199ms → 200ms" while calling it unchanged, or the reverse:
 * two values a tenth apart that round to the same string labelled a change.
 *
 * Still milliseconds whatever unit the string ends up in — it is a quantity for
 * arithmetic, not a label.
 */
export const getRoundedLatencyMs = (ms: number): number => {
  const { unit, value } = getScaledLatency(ms);
  return value * unit.scale;
};

/**
 * A latency, in the unit that makes it readable and at the precision the user
 * can act on.
 *
 * No space before the unit, matching `formatUtilisation`. `formatRps` is the
 * odd one out and deliberately so: it omits `rps` for callers to append, because
 * `rps` is a word and `ms` and `%` are not.
 */
export const formatLatency = (ms: number): string => {
  const { unit, value } = getScaledLatency(ms);
  return `${String(value)}${unit.suffix}`;
};

/** `formatLatency` with its figure and its unit apart, for a figure set larger than its unit. */
export const splitLatency = (ms: number): { figure: string; unit: string } => {
  const { unit, value } = getScaledLatency(ms);
  return { figure: String(value), unit: unit.suffix };
};

/**
 * `formatErrorRate`'s rounding, as a percentage-point number rather than a
 * string. See `getRoundedLatencyMs` for why a delta wants this instead of the
 * raw fraction.
 */
export const getRoundedErrorPercent = (errorRate: number): number => {
  const percent = errorRate * 100;
  return percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent);
};

/**
 * An error rate for a surface with a width budget.
 *
 * One decimal below ten percent and none above, because the node face is 168
 * world units and the difference between `1.2%` and `1%` is worth a character
 * where the difference between `100.0%` and `100%` is not. Everything is broken
 * either way at the top of the range; near the floor a tenth is the whole
 * signal.
 */
export const formatErrorRate = (errorRate: number): string => {
  // The precision is read from the rounded value, so a rate that rounds up to ten prints whole.
  const rounded = getRoundedErrorPercent(errorRate);
  return `${rounded < 10 ? rounded.toFixed(1) : rounded.toString()}%`;
};

/**
 * A dimensionless cost weight with its unit, at the precision it is authored with: "1.85 units".
 *
 * Two decimals at most and trailing zeros dropped, because the registry states
 * `1.85` and `3` and a column showing `1.85` beside `3.00` implies the second
 * was measured to the same place. `scenario/objective.ts` is still the only place a
 * currency appears — this is the unit, not a bill.
 */
export const formatCostUnits = (costUnits: number): string => {
  if (!Number.isFinite(costUnits)) return "—";

  const rounded = Number(costUnits.toFixed(2));
  return `${String(rounded)} ${rounded === 1 ? "unit" : "units"}`;
};

const ONES = { scale: 1, suffix: "" } as const;

/** Smallest first, so that a rate can climb to the next unit once it rounds up to it. */
const RATE_UNITS = [ONES, { scale: 1e3, suffix: "k" }, { scale: 1e6, suffix: "M" }] as const;

type RateUnit = (typeof RATE_UNITS)[number];

/**
 * The rate at the precision it is printed in one unit: a tenth below ten of a unit and whole
 * otherwise. The precision is read from the rounded value, so a rate that rounds up to ten
 * prints whole.
 */
const getPrintedRate = (rps: number, unit: RateUnit) => {
  const scaled = rps / unit.scale;
  const roundedToTenth = Math.round(scaled * 10) / 10;
  const hasDecimal = unit !== ONES && Math.abs(roundedToTenth) < 10;

  return {
    value: hasDecimal ? roundedToTenth : Math.round(scaled),
    decimals: hasDecimal ? 1 : 0,
  };
};

/**
 * The largest unit that the rate reaches once it is rounded in the unit below.
 * 999.6 prints as `1.0k`, not as `1000`, and 999600 prints as `1.0M`, not as `1000k`.
 */
const pickRateUnit = (rps: number): RateUnit =>
  RATE_UNITS.reduce<RateUnit>(
    (smaller, larger) =>
      Math.abs(getPrintedRate(rps, smaller).value * smaller.scale) >= larger.scale
        ? larger
        : smaller,
    ONES,
  );

/**
 * A billion requests per second is not a system anyone is designing; it is a
 * cycle that has not settled. Bounded for the same reason a utilisation is, at the
 * lowest rate that would print as `1000M`.
 */
const MAX_QUOTED_RPS = 999.5e6;

/**
 * A request rate, without the unit — callers append `rps` where they want it.
 *
 * One decimal below ten of a unit and none above, which is the rule the traffic
 * bar already used: `2.4k` carries something `2k` loses, and `847k` does not
 * need a tenth. A rate below ten a second keeps two significant figures for the
 * same reason, with no trailing zero: `1.7`, `0.36`, `5`. Every other surface was printing `Math.round`, so the bar said
 * `24k` while the inspector said `24000` — the same quantity, spelled two ways,
 * a glance apart.
 */
export const formatRps = (rps: number): string => {
  if (!Number.isFinite(rps) || Math.abs(rps) >= MAX_QUOTED_RPS) return ">999M";

  // Below one a second, rounding prints a zero that is not one (A17, A25). Below
  // ten, it prints `2` for a measured 1.72, which is the rate of a small system (A59).
  if (Math.abs(rps) > 0 && Math.abs(rps) < 10) return String(Number(rps.toPrecision(2)));

  const unit = pickRateUnit(rps);
  const { value, decimals } = getPrintedRate(rps, unit);
  return `${value.toFixed(decimals)}${unit.suffix}`;
};

/** The sign before a figure past the break. A surface that a screen reader reads says "about". */
export const APPROXIMATE_SIGN = "≈";

/** A latency past the break: "≈800ms", "≈1.4s". */
export const formatPastBreakLatency = (ms: number): string =>
  `${APPROXIMATE_SIGN}${formatLatency(toPastBreakFigure(ms))}`;

/**
 * An error share past the break: "≈20%", "≈95%". No errors and only errors are verdicts, and print
 * as they are, with no sign.
 */
export const formatPastBreakErrorRate = (errorRate: number): string => {
  if (!(errorRate > 0) || errorRate >= 1) return formatErrorRate(errorRate);

  const percent = Number((toPastBreakShare(errorRate) * 100).toPrecision(12));
  return `${APPROXIMATE_SIGN}${String(percent)}%`;
};

/** A rate past the break, with no tenth that it does not have: "≈6k", "≈1.4k", "≈200". */
export const formatPastBreakRps = (rps: number): string =>
  `${APPROXIMATE_SIGN}${formatRps(toPastBreakFigure(rps)).replace(/\.0(?=[kM]?$)/, "")}`;

/** The rate on a meter past the break, to two digits: "≈2.4k", "≈13k". */
export const formatMeterPastBreakRps = (rps: number): string =>
  `${APPROXIMATE_SIGN}${formatRps(toMeterFigure(rps)).replace(/\.0(?=[kM]?$)/, "")}`;

/** What a node or an edge says about its figures. */
export interface PastBreakMarks {
  isPastBreak?: true;
  isRatePastBreak?: true;
}

/** A latency of a node, an edge or the system, rounded and marked where it is past the break. */
export const formatLatencyOf = (marks: PastBreakMarks, ms: number): string =>
  marks.isPastBreak ? formatPastBreakLatency(ms) : formatLatency(ms);

/** An error share of a node, an edge or the system, rounded and marked where it is past the break. */
export const formatErrorRateOf = (marks: PastBreakMarks, errorRate: number): string =>
  marks.isPastBreak ? formatPastBreakErrorRate(errorRate) : formatErrorRate(errorRate);

/** The requests per second of a node or an edge, rounded and marked where retries or refusals feed them. */
export const formatRpsOf = (marks: PastBreakMarks, rps: number): string =>
  marks.isRatePastBreak ? formatPastBreakRps(rps) : formatRps(rps);

/** A multiple of the traffic, at most two decimals: `1×`, `2.5×`, `4.25×`. */
export const formatTrafficFactor = (factor: number): string =>
  `${factor.toFixed(2).replace(/\.?0+$/, "")}×`;
