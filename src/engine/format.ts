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
 * A node's utilisation as a percentage. `1` is exactly at capacity, so this
 * reads past 100% routinely and that is the point.
 */
export const formatUtilisation = (utilisation: number): string => {
  const percent = Math.round(utilisation * 100);

  return Number.isFinite(percent) && percent <= MAX_QUOTED_PERCENT
    ? `${percent.toString()}%`
    : `>${String(MAX_QUOTED_PERCENT)}%`;
};
