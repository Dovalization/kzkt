/** One caller of the shared store, with a pool that stays full. */
export interface ClosedCaller {
  /** Its request slots. A full pool holds this many requests at all times. */
  threads: number;
  /** The servers that do its own work. */
  servers: number;
  meanMs: number;
  /** The calls to the store that one request makes, on average. */
  callsPerRequest: number;
}

export interface SharedStore {
  servers: number;
  meanMs: number;
}

const MS_PER_SECOND = 1000;

/** The sum of `termAt(j)` for j from 1 to each index. */
const runningSums = (length: number, termAt: (index: number) => number): number[] =>
  Array.from({ length }, (_, index) => index).reduce<number[]>((sums, index) => {
    sums.push(index === 0 ? 0 : (sums[index - 1] ?? 0) + termAt(index));
    return sums;
  }, []);

/** The logarithm of the weight of `count` requests at a station of `servers` servers. */
const logServingFor = (servers: number, most: number): number[] =>
  runningSums(most + 1, (count) => Math.log(Math.min(count, servers)));

/**
 * The exact rate, in requests per second, of each of two callers whose pools
 * stay full and share one store.
 *
 * Each pool is then a fixed population of requests, each one doing its own
 * work and then waiting for the store. With exponential service times and
 * one queue in the order of arrival at each station, this closed network has
 * a product form (Baskett, Chandy, Muntz and Palacios, 1975). The weight of a
 * state, where `k` requests of each caller are at the store, is the product of
 * one factor for each station. Mean value analysis computes the same answer;
 * this sums the distribution itself, in logarithms, which keeps it stable.
 */
export const exactRatesAtSharedStore = (
  callers: readonly [ClosedCaller, ClosedCaller],
  store: SharedStore,
): [number, number] => {
  const [first, second] = callers;
  const total = first.threads + second.threads;
  const logFactorials = runningSums(total + 1, Math.log);
  const logStoreServing = logServingFor(store.servers, total);
  const logOwnServing = callers.map((caller) => logServingFor(caller.servers, caller.threads));

  const ownLogWeight = (callerIndex: number, count: number): number => {
    const caller = callers[callerIndex];
    return caller
      ? count * Math.log(caller.meanMs) - (logOwnServing[callerIndex]?.[count] ?? 0)
      : 0;
  };
  const storeLogWeight = (firstCount: number, secondCount: number): number =>
    (logFactorials[firstCount + secondCount] ?? 0) -
    (logFactorials[firstCount] ?? 0) -
    (logFactorials[secondCount] ?? 0) +
    firstCount * Math.log(first.callsPerRequest * store.meanMs) +
    secondCount * Math.log(second.callsPerRequest * store.meanMs) -
    (logStoreServing[firstCount + secondCount] ?? 0);

  const states = Array.from({ length: first.threads + 1 }, (_, firstAtStore) =>
    Array.from({ length: second.threads + 1 }, (__, secondAtStore) => ({
      firstOwn: first.threads - firstAtStore,
      secondOwn: second.threads - secondAtStore,
      logWeight:
        ownLogWeight(0, first.threads - firstAtStore) +
        ownLogWeight(1, second.threads - secondAtStore) +
        storeLogWeight(firstAtStore, secondAtStore),
    })),
  ).flat();
  const largest = Math.max(...states.map((state) => state.logWeight));
  const weighted = states.map((state) => ({
    ...state,
    weight: Math.exp(state.logWeight - largest),
  }));
  const totalWeight = weighted.reduce((sum, state) => sum + state.weight, 0);
  const meanBusy = (ownOf: (state: (typeof weighted)[number]) => number, servers: number): number =>
    weighted.reduce((sum, state) => sum + state.weight * Math.min(ownOf(state), servers), 0) /
    totalWeight;

  return [
    (meanBusy((state) => state.firstOwn, first.servers) / first.meanMs) * MS_PER_SECOND,
    (meanBusy((state) => state.secondOwn, second.servers) / second.meanMs) * MS_PER_SECOND,
  ];
};
