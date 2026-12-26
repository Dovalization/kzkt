import { isFailing } from "kzkt/simulation/node-status";

import { RETRYING_AMPLIFICATION_RATIO } from "./edge-badges";

import type { EdgeState } from "kzkt/simulation/output";

export type EdgeStatus = "failing" | "retrying" | "healthy";

/** Why the calls on an edge fail: the largest of the three parts that make up its error rate. */
export type CallFailure = "target" | "timeout" | "breaker";

/**
 * What the calls on an edge do, or its reads or its writes alone. The dashes of the board, the hover
 * panel and the inspector all ask here, so they agree.
 *
 * It fails from the share that makes a node failing. A lost call outranks a retried one, because a
 * retry that succeeds costs time only.
 */
export const getEdgeStatus = (
  calls: Pick<EdgeState, "errorRate" | "amplification">,
): EdgeStatus => {
  if (isFailing(calls)) return "failing";
  return calls.amplification >= RETRYING_AMPLIFICATION_RATIO ? "retrying" : "healthy";
};

export const findCallFailure = ({ errorBreakdown }: EdgeState): CallFailure => {
  const { targetFailedRate, timedOutRate, breakerRejectedRate } = errorBreakdown;
  if (targetFailedRate >= Math.max(timedOutRate, breakerRejectedRate)) return "target";
  return timedOutRate >= breakerRejectedRate ? "timeout" : "breaker";
};
