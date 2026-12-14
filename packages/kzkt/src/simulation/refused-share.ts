/** The share that a stated rate limit refused. Zero where the node states no limit. */
export const getRefusedShare = (state: {
  offeredRps: number;
  rateLimit?: { conformingRps: number };
}): number =>
  state.rateLimit !== undefined && state.offeredRps > 0
    ? 1 - state.rateLimit.conformingRps / state.offeredRps
    : 0;
