import { APPROXIMATE_SIGN, formatPastBreakErrorRate } from "./figure-format";
import { FAILING_ERROR_SHARE } from "./node-status";
import { isConverged, type SolveResult } from "./output";

/** The share of the requests that fail in the two states of a design that is in a retry storm. */
export interface StormErrors {
  inStorm: string;
  beforeStorm: string;
}

/** A storm is an estimate at each share, so all of the requests get the sign too. */
export const formatStormShare = (share: number): string =>
  share >= 1 ? `${APPROXIMATE_SIGN}100%` : formatPastBreakErrorRate(share);

const formatShareBeforeStorm = (share: number): string =>
  share < FAILING_ERROR_SHARE ? "fewer than 1%" : formatStormShare(share);

/**
 * The errors in the storm and before it, where the figures of the solve are those of a retry storm.
 * Absent where the design has one state, and where the solve did not settle.
 */
export const findStormErrors = (
  solution: Pick<SolveResult, "status" | "system" | "retryStorm">,
): StormErrors | undefined => {
  const { retryStorm, system } = solution;
  const isInStorm = retryStorm?.state === "retry-storm" && isConverged(solution);
  if (!isInStorm || retryStorm.otherState === undefined) return undefined;
  return {
    inStorm: formatStormShare(system.errorRate),
    beforeStorm: formatShareBeforeStorm(retryStorm.otherState.errorRate),
  };
};
