import type { NodeState } from "./output";
import type { ObservedFigures } from "kzkt/design/design";

/**
 * A figure of the board beside the figure that production shows.
 *
 * The solver never reads `observed`. This file is where the two meet, after
 * the solve, so the question "how far is the model from the system" has one
 * answer for the inspector and for any other caller.
 */

/**
 * How far two rates can be apart and still be the same load.
 *
 * An import rounds each fanout to three significant digits, which moves the
 * rate of the board at a node by less than 1%. A latency moves with the load,
 * so 5% is wide enough for that rounding and narrow enough to compare.
 */
export const RATE_AGREEMENT = 0.05;

export type ObservedComparison =
  /** `(board − observed) ÷ observed`. */
  | { kind: "difference"; fraction: number }
  /** The board carries a different load: its rate ÷ the observed rate. */
  | { kind: "otherRate"; factor: number }
  /** Nobody observed a rate, or the observed figure is zero. */
  | { kind: "noRate" };

const fractionFrom = (boardFigure: number, observedFigure: number): number =>
  (boardFigure - observedFigure) / observedFigure;

/**
 * One comparison for each figure that somebody observed.
 *
 * A latency has a difference only where the rate of the board agrees with the
 * observed rate of this node. Where it does not, the row says at what multiple
 * of the observed rate the board is, and no percentage: a tail at four times
 * the load is not a wrong tail.
 */
export const compareObserved = (
  observed: ObservedFigures,
  board: Pick<NodeState, "offeredRps" | "latencyP50Ms" | "latencyMs">,
): Partial<Record<keyof ObservedFigures, ObservedComparison>> => {
  const hasRate = observed.rps !== undefined && observed.rps > 0;
  const rateFraction =
    observed.rps !== undefined && hasRate ? fractionFrom(board.offeredRps, observed.rps) : 0;

  const latency = (observedMs: number, boardMs: number): ObservedComparison => {
    if (!hasRate || observedMs <= 0) return { kind: "noRate" };
    if (Math.abs(rateFraction) > RATE_AGREEMENT) {
      return { kind: "otherRate", factor: rateFraction + 1 };
    }
    return { kind: "difference", fraction: fractionFrom(boardMs, observedMs) };
  };

  return {
    ...(observed.rps === undefined
      ? {}
      : { rps: hasRate ? { kind: "difference", fraction: rateFraction } : { kind: "noRate" } }),
    ...(observed.p50Ms === undefined ? {} : { p50Ms: latency(observed.p50Ms, board.latencyP50Ms) }),
    ...(observed.p99Ms === undefined ? {} : { p99Ms: latency(observed.p99Ms, board.latencyMs) }),
  };
};
