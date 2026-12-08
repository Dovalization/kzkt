/** The exact answer of M/M/c, which the event simulation is checked against. `MODEL.md` §9.5. */

/** The Erlang C probability that a request waits, for `servers` at load `utilisation`. */
export const erlangWaitProbability = (servers: number, utilisation: number): number => {
  const offered = servers * utilisation;
  const blocking = Array.from({ length: servers }, (_, index) => index + 1).reduce(
    (previous, count) => (offered * previous) / (count + offered * previous),
    1,
  );
  return blocking / (1 - utilisation * (1 - blocking));
};

/**
 * The exact quantile of the time in M/M/c: a wait that is zero or exponential at the drain rate,
 * plus an exponential service.
 */
export const exactSojournQuantileMs = (
  servers: number,
  utilisation: number,
  quantile: number,
  meanServiceMs: number,
): number => {
  const serviceRate = 1 / meanServiceMs;
  const drainRate = servers * serviceRate * (1 - utilisation);
  const waits = erlangWaitProbability(servers, utilisation);
  const cumulative = (timeMs: number): number => {
    const served = 1 - Math.exp(-serviceRate * timeMs);
    const waitedAndServed =
      Math.abs(drainRate - serviceRate) < 1e-12
        ? 1 - Math.exp(-serviceRate * timeMs) * (1 + serviceRate * timeMs)
        : 1 -
          (drainRate * Math.exp(-serviceRate * timeMs) -
            serviceRate * Math.exp(-drainRate * timeMs)) /
            (drainRate - serviceRate);
    return (1 - waits) * served + waits * waitedAndServed;
  };

  const bracket = Array.from({ length: 100 }).reduce<{ low: number; high: number }>(
    ({ low, high }) => {
      const middle = (low + high) / 2;
      return cumulative(middle) < quantile ? { low: middle, high } : { low, high: middle };
    },
    { low: 0, high: meanServiceMs * 1000 },
  );
  return (bracket.low + bracket.high) / 2;
};
