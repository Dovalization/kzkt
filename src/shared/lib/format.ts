/**
 * How solver numbers get written down, so every surface showing the same value
 * writes it the same way.
 *
 * The same reasoning as `node-geometry`: the board, the inspector and the
 * traffic sweep all print a node's utilisation, and a face reading `>999%`
 * beside a panel reading `409927646082434470000%` is a discrepancy nobody
 * thinks to write a test for.
 */

import type { Objective } from "kzkt/scenario/scenario";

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
 * Where an error rate starts being worth saying out loud.
 *
 * A healthy system carries a baseline — the registry gives every component a
 * `baseErrorRate` — so a surface that reacts to any nonzero figure glows
 * forever, which is the nagging ADR-033 rules out. One in a hundred
 * requests failing is where a user should look up.
 */
export const ERROR_FLOOR = 0.01;

/**
 * Whether a node is worth flagging as failing.
 *
 * Beside `ERROR_FLOOR` rather than beside either caller, for the reason the
 * floor itself is here: the node face reaches for it to swap latency out of the
 * caption, and the badge reaches for it to decide whether to draw at all. Those
 * two answering differently would put a red badge on a node whose caption says
 * it is fine.
 *
 * A lower bar than `saturated`, and a different question from it — a node can
 * be idle and failing, or full and fine.
 */
export const isFailing = (state: { errorRate: number }): boolean => state.errorRate >= ERROR_FLOOR;

/**
 * What fraction of what arrived never got served.
 *
 * `offeredRps - throughputRps` over offered. Admission control opens that gap —
 * `shedAbove` rejects past a threshold rather than queueing forever — and this
 * was computed on every solve and displayed on no surface at all until the hover
 * reveal, so a node dropping 40% of its traffic said so nowhere.
 *
 * Here rather than beside either reader for the reason `ERROR_FLOOR` is: the
 * reveal and the inspector both print it, and two derivations of one quantity is
 * how they end up disagreeing.
 */
export const getShedShare = (state: { offeredRps: number; throughputRps: number }): number =>
  state.offeredRps > 0 ? Math.max(0, state.offeredRps - state.throughputRps) / state.offeredRps : 0;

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
 * One place rather than two because `formatLatency` and `roundedLatencyMs` have
 * to agree exactly: the second exists so a delta row can ask "did this change"
 * at the precision the two sides are PRINTED at, and a display that rounds
 * 909220 to `15min` while the comparison still sees the full number would
 * report a change nobody can see — the failure its own doc comment warns about,
 * arrived at from the other side.
 */
const scaledLatency = (ms: number) => {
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
export const roundedLatencyMs = (ms: number): number => {
  const { unit, value } = scaledLatency(ms);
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
  const { unit, value } = scaledLatency(ms);
  return `${String(value)}${unit.suffix}`;
};

/** `formatLatency` with its figure and its unit apart, for a figure set larger than its unit. */
export const splitLatency = (ms: number): { figure: string; unit: string } => {
  const { unit, value } = scaledLatency(ms);
  return { figure: String(value), unit: unit.suffix };
};

/**
 * `formatErrorRate`'s rounding, as a percentage-point number rather than a
 * string. See `roundedLatencyMs` for why a delta wants this instead of the
 * raw fraction.
 */
export const roundedErrorPercent = (errorRate: number): number => {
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
  const rounded = roundedErrorPercent(errorRate);
  return `${rounded < 10 ? rounded.toFixed(1) : rounded.toString()}%`;
};

/**
 * The share answered, written so that it and `formatErrorRate` of the same rate add to 100%:
 * `98.8%` beside `1.2%`, and `14%` beside `86%`.
 */
export const formatAnsweredRate = (errorRate: number): string => {
  const errorPercent = roundedErrorPercent(errorRate);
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
