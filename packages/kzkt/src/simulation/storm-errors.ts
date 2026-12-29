import { APPROXIMATE_SIGN, formatPastBreakErrorRate } from "./figure-format";
import { FAILING_ERROR_SHARE } from "./node-status";
import { isConverged, type SolveResult } from "./output";

/** The share of the requests that fail in the two states of a design that is in a retry storm. */
export interface StormErrors {
  inStorm: string;
  /** Absent where the calm state did not settle. */
  beforeStorm?: string;
}

/** A storm is an estimate at each share, so all of the requests get the sign too. */
export const formatStormShare = (share: number): string =>
  share >= 1 ? `${APPROXIMATE_SIGN}100%` : formatPastBreakErrorRate(share);

const formatShareBeforeStorm = (share: number): string =>
  share < FAILING_ERROR_SHARE ? "fewer than 1%" : formatStormShare(share);

/**
 * The errors in the storm and before it, where the figures of the solve are those of a retry storm.
 * Absent where the figures are of another state, and where the solve did not settle.
 */
export const findStormErrors = (
  solution: Pick<SolveResult, "status" | "system" | "retryStorm">,
): StormErrors | undefined => {
  const { retryStorm, system } = solution;
  const isInStorm = retryStorm?.state === "retry-storm" && isConverged(solution);
  if (!isInStorm) return undefined;

  const inStorm = formatStormShare(system.errorRate);
  const { otherState } = retryStorm;
  return otherState === undefined
    ? { inStorm }
    : { inStorm, beforeStorm: formatShareBeforeStorm(otherState.errorRate) };
};
