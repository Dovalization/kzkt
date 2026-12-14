/** The share that a stated rate limit refused. Zero where the node states no limit. */
export const getRefusedShare = (state: {
  offeredRps: number;
  rateLimit?: { conformingRps: number };
}): number =>
  state.rateLimit !== undefined && state.offeredRps > 0
    ? 1 - state.rateLimit.conformingRps / state.offeredRps
    : 0;

/**
 * The share of the calls on an edge that the stated rate limit of its target refuses, over the
 * request classes that the edge carries. Absent where the target states no limit.
 */
export const getEdgeRefusedShare = (
  edge: { byRequestClass?: Record<string, { attemptedRps: number }> },
  target: {
    rateLimit?: unknown;
    byRequestClass?: Record<string, { offeredRps: number; conformingRps?: number }>;
  },
): number | undefined => {
  if (target.rateLimit === undefined) return undefined;
  const classShares = Object.entries(edge.byRequestClass ?? {}).flatMap(
    ([requestClassId, { attemptedRps }]) => {
      const atTarget = target.byRequestClass?.[requestClassId];
      if (atTarget === undefined || atTarget.offeredRps <= 0) return [];
      const conformingRps = atTarget.conformingRps ?? atTarget.offeredRps;
      return [{ attemptedRps, refusedShare: 1 - conformingRps / atTarget.offeredRps }];
    },
  );
  const attemptedTotal = classShares.reduce((total, each) => total + each.attemptedRps, 0);
  const refusedTotal = classShares.reduce(
    (total, each) => total + each.attemptedRps * each.refusedShare,
    0,
  );
  return attemptedTotal > 0 ? refusedTotal / attemptedTotal : 0;
};
