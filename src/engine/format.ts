/**
 * How solver numbers get written down, so every surface showing the same value
 * writes it the same way.
 *
 * The same reasoning as `node-geometry`: the board, the inspector and the
 * traffic sweep all print a node's utilisation, and a face reading `>999%`
 * beside a panel reading `409927646082434470000%` is a discrepancy nobody
 * thinks to write a test for.
 */

/**
 * Past this, a utilisation is written as a bound rather than a figure.
 *
 * A runaway cycle reaches ratios around 4e18 by the solver's iteration cap, so
 * `Math.round(utilisation * 100)` is twenty-one digits — which overflows the
 * 168-unit node face, and reads as a crash rather than as a number. The digits
 * are also a precision an unsettled solve does not have; `SolveOutcome` says as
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
 * forever, which is the nagging `docs/DESIGN.md` rules out. One in a hundred
 * requests failing is where a reader should look up.
 *
 * Here rather than beside any one of them because the traffic bar, the history
 * timeline and the node face all draw the same line, and three copies of a
 * threshold is how two of them end up somewhere else.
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
 * `offeredRps - servedRps` over offered. Admission control opens that gap —
 * `shedAbove` rejects past a threshold rather than queueing forever — and this
 * was computed on every solve and displayed on no surface at all until the hover
 * reveal, so a node dropping 40% of its traffic said so nowhere.
 *
 * Here rather than beside either reader for the reason `ERROR_FLOOR` is: the
 * reveal and the inspector both print it, and two derivations of one quantity is
 * how they end up disagreeing.
 */
export const shedFractionOf = (state: { offeredRps: number; servedRps: number }): number =>
  state.offeredRps > 0 ? Math.max(0, state.offeredRps - state.servedRps) / state.offeredRps : 0;

/**
 * A latency, at the precision the reader can act on.
 *
 * A tenth below 100ms and none above. Under a hundred the tenth is signal —
 * 74.8 against 80.2 is the difference a counterfactual is showing you — and at
 * 250ms nobody is going to care about the 0.4.
 *
 * No space before the unit, matching `formatUtilisation`. `formatRps` is the
 * odd one out and deliberately so: it omits `rps` for callers to append, because
 * `rps` is a word and `ms` and `%` are not.
 */
export const formatLatency = (ms: number): string =>
  ms >= 100 ? `${Math.round(ms).toString()}ms` : `${ms.toFixed(1)}ms`;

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
  const percent = errorRate * 100;
  return `${percent < 10 ? percent.toFixed(1) : Math.round(percent).toString()}%`;
};

/**
 * A node's utilisation as a percentage. `1` is exactly at capacity, so this
 * reads past 100% routinely and that is the point.
 */
export const formatUtilisation = (utilisation: number): string => {
  const percent = Math.round(utilisation * 100);

  return Number.isFinite(percent) && percent <= MAX_QUOTED_PERCENT
    ? `${percent.toString()}%`
    : `>${String(MAX_QUOTED_PERCENT)}%`;
};

/** Largest first, so the first match is the right one. */
const RATE_UNITS = [
  { scale: 1e6, suffix: "M" },
  { scale: 1e3, suffix: "k" },
] as const;

/**
 * A billion requests per second is not a system anyone is designing; it is a
 * cycle that has not settled. Bounded for the same reason a utilisation is.
 */
const MAX_QUOTED_RPS = 1e9;

/**
 * A request rate, without the unit — callers append `rps` where they want it.
 *
 * One decimal below ten of a unit and none above, which is the rule the traffic
 * bar already used: `2.4k` carries something `2k` loses, and `847k` does not
 * need a tenth. Every other surface was printing `Math.round`, so the bar said
 * `24k` while the inspector said `24000` — the same quantity, spelled two ways,
 * a glance apart.
 */
export const formatRps = (rps: number): string => {
  if (!Number.isFinite(rps) || Math.abs(rps) >= MAX_QUOTED_RPS) return ">999M";

  const unit = RATE_UNITS.find(({ scale }) => Math.abs(rps) >= scale);
  if (!unit) return Math.round(rps).toString();

  const scaled = rps / unit.scale;
  return `${scaled.toFixed(Math.abs(scaled) < 10 ? 1 : 0)}${unit.suffix}`;
};

/**
 * How much more this node could take, as a multiple of what it is taking.
 *
 * The number the tool's premise is about. You assemble a system, turn traffic up,
 * and find what saturates first — and what saturates first is the SMALLEST
 * headroom on the board. `utilisation` is the same fact inverted, but a percentage
 * answers "how full" where a reader is asking "how much more", and the two rank
 * nodes in opposite directions.
 *
 * It replaced `util` on the card, which was not a trade: the meter above it reads
 * `2.0k / 18k rps`, and `utilisation = offered / (replicas × rpsPerReplica)` is
 * that same division. The card was stating one fact twice, twenty units apart.
 *
 * One expression across both regimes rather than a phrase per side. Past capacity
 * this reads `×0.8`, which is true in the same sense — the node can serve eight
 * tenths of what it is being handed. A second wording at the boundary would put a
 * step change in a figure people are meant to compare across nodes.
 *
 * Absent for a node with no ceiling. A source has nothing to be a multiple of, and
 * `×∞` is a claim rather than a reading.
 */
export const formatHeadroom = (utilisation: number, hasCeiling: boolean): string | undefined => {
  if (!hasCeiling || utilisation <= 0) return undefined;

  const multiple = 1 / utilisation;
  // Two significant figures below ten, none above: the difference between ×9.1
  // and ×9.2 is worth reading and the difference between ×47 and ×47.3 is not.
  return multiple >= 10 ? `×${Math.round(multiple).toString()}` : `×${multiple.toFixed(1)}`;
};

/**
 * A label as it is shown, which is sentence case.
 *
 * Applied at DISPLAY rather than stored capitalised, because these strings are also keys:
 * `FIGURE_GLYPH` and `BADGE_ICON` are looked up by label, and `statusBadgesFor` compares
 * one against `"queued"` to keep a source from claiming a queue. Capitalising the source
 * would have to change all three in step, and the first one missed fails silently — a
 * figure that simply has no glyph.
 *
 * Here rather than in either caller so the card and the tooltip cannot disagree about how a
 * word is written. Only the FIRST letter, so `hit rate` becomes `Hit rate` rather than
 * `Hit Rate` — these are labels in a sentence, not headings.
 */
export const capitaliseLabel = (label: string): string =>
  label.charAt(0).toUpperCase() + label.slice(1);
