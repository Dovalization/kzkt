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

/** The fewest requests whose median has a 90% interval: `docs/reference/FORMAT.md` §5.3.2. */
export const FEWEST_REQUESTS_FOR_INTERVAL = 5;

export type ComparedFigure = "rps" | "latencyP50Ms" | "latencyP99Ms";

export type ObservedComparison =
  /** `(board − observed) ÷ observed`. */
  | { kind: "difference"; fraction: number }
  /** The board carries a different load: its rate ÷ the observed rate. */
  | { kind: "otherRate"; factor: number }
  /** Nobody observed a rate, or the observed figure is zero. */
  | { kind: "noRate" }
  /** The observed p50 rests on too few requests for an interval, so no difference holds. */
  | { kind: "tooFewRequests"; requestCount: number }
  /** The board's p50 is inside the 90% interval of the observed median. */
  | { kind: "insideInterval" };

const getRelativeDifference = (boardFigure: number, observedFigure: number): number =>
  (boardFigure - observedFigure) / observedFigure;

/**
 * One comparison for each figure that somebody observed.
 *
 * A latency has a difference only where the rate of the board agrees with the
 * observed rate of this node. Where it does not, the row says at what multiple
 * of the observed rate the board is, and no percentage: a tail at four times
 * the load is not a wrong tail.
 *
 * A p50 also has a difference only where the requests behind it can show one:
 * from 5 requests, and with the board's p50 outside the interval of the
 * observed median. A p50 with no count, as a user types it, has a difference.
 */
export const compareObserved = (
  observed: ObservedFigures,
  board: Pick<NodeState, "offeredRps" | "latencyP50Ms" | "latencyP99Ms">,
): Partial<Record<ComparedFigure, ObservedComparison>> => {
  const hasRate = observed.rps !== undefined && observed.rps > 0;
  const rateFraction =
    observed.rps !== undefined && hasRate
      ? getRelativeDifference(board.offeredRps, observed.rps)
      : 0;

  const compareLatency = (observedMs: number, boardMs: number): ObservedComparison => {
    if (!hasRate || observedMs <= 0) return { kind: "noRate" };
    if (Math.abs(rateFraction) > RATE_AGREEMENT) {
      return { kind: "otherRate", factor: rateFraction + 1 };
    }
    return { kind: "difference", fraction: getRelativeDifference(boardMs, observedMs) };
  };

  const median = (observedMs: number, boardMs: number): ObservedComparison => {
    const comparison = compareLatency(observedMs, boardMs);
    if (comparison.kind !== "difference") return comparison;
    if (
      observed.requestCount !== undefined &&
      observed.requestCount < FEWEST_REQUESTS_FOR_INTERVAL
    ) {
      return { kind: "tooFewRequests", requestCount: observed.requestCount };
    }
    const { latencyP50LowMs: p50LowMs, latencyP50HighMs: p50HighMs } = observed;
    const isInsideInterval =
      p50LowMs !== undefined &&
      p50HighMs !== undefined &&
      boardMs >= p50LowMs &&
      boardMs <= p50HighMs;
    return isInsideInterval ? { kind: "insideInterval" } : comparison;
  };

  return {
    ...(observed.rps === undefined
      ? {}
      : { rps: hasRate ? { kind: "difference", fraction: rateFraction } : { kind: "noRate" } }),
    ...(observed.latencyP50Ms === undefined
      ? {}
      : { latencyP50Ms: median(observed.latencyP50Ms, board.latencyP50Ms) }),
    ...(observed.latencyP99Ms === undefined
      ? {}
      : { latencyP99Ms: compareLatency(observed.latencyP99Ms, board.latencyP99Ms) }),
  };
};
