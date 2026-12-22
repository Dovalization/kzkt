import { ERROR_FLOOR } from "@/shared/lib/format";

import { RETRYING_AMPLIFICATION_RATIO } from "./edge-badges";

import type { EdgeState } from "kzkt/simulation/output";

export type EdgeStatus = "failing" | "retrying" | "healthy";

/** Why the calls on an edge fail: the largest of the three parts that make up its error rate. */
export type CallFailure = "target" | "timeout" | "breaker";

/** What the calls on an edge do. A lost call outranks a retried one, as on the board. */
export const getEdgeStatus = (state: EdgeState): EdgeStatus => {
  if (state.errorRate >= ERROR_FLOOR) return "failing";
  return state.amplification >= RETRYING_AMPLIFICATION_RATIO ? "retrying" : "healthy";
};

export const findCallFailure = ({ errorBreakdown }: EdgeState): CallFailure => {
  const { targetFailedRate, timedOutRate, breakerRejectedRate } = errorBreakdown;
  if (targetFailedRate >= Math.max(timedOutRate, breakerRejectedRate)) return "target";
  return timedOutRate >= breakerRejectedRate ? "timeout" : "breaker";
};
