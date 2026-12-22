import { pow } from "./correctly-rounded";
import { erlangBlockingProbability } from "./node";

/**
 * One replica's thread pool as a closed network. Each of its threads holds one
 * request, which works on one of the servers for its service demand and then
 * waits on its calls, which no other request slows.
 */
export interface ClosedNetwork {
  threadCount: number;
  serverCount: number;
  /** The part of the node's own work that a request does on a server. */
  serviceDemandMeanMs: number;
  /** The rest of the holding time: the calls, and the part of the own work that waits for no server. */
  callWaitMeanMs: number;
  /** The node's own work, on a server and off it. */
  ownWorkMeanMs: number;
  /** How much the requests at the servers vary, against 1 for exponential work. Absent is 1. */
  variabilityRatio?: number;
}

/** What reaches one replica's pool: its offered rate, and the places of its queue. */
export interface PoolLoad {
  offeredRps: number;
  queueCapacityCount: number;
}

/**
 * The most a thread pool serves, in requests a second, with all of its threads
 * held. The weight of `n` requests at the servers comes from the weight of
 * `n − 1`, and the sums are divided down when they grow too large to hold.
 * One step for each thread: `solve()` bounds the thread count first, and no other caller does.
 */
const getExponentialNetworkRps = ({
  threadCount,
  serverCount,
  serviceDemandMeanMs,
  callWaitMeanMs,
}: ClosedNetwork): number => {
  if (callWaitMeanMs <= 0) return (Math.min(threadCount, serverCount) / serviceDemandMeanMs) * 1000;
  const TOO_LARGE = 1e250;
  const NEGLIGIBLE = 1e-18;
  const sums = { atServers: 0, weight: 1, total: 1, busy: 0, isTailNegligible: false };
  while (sums.atServers < threadCount && !sums.isTailNegligible) {
    sums.atServers += 1;
    sums.weight *=
      ((threadCount - sums.atServers + 1) * serviceDemandMeanMs) /
      (callWaitMeanMs * Math.min(sums.atServers, serverCount));
    sums.total += sums.weight;
    sums.busy += sums.weight * Math.min(sums.atServers, serverCount);
    if (sums.total > TOO_LARGE) {
      sums.weight /= TOO_LARGE;
      sums.total /= TOO_LARGE;
      sums.busy /= TOO_LARGE;
    }
    sums.isTailNegligible = sums.atServers > serverCount && sums.weight < sums.total * NEGLIGIBLE;
  }
  return (sums.busy / sums.total / serviceDemandMeanMs) * 1000;
};

const MAX_LIMIT_BISECTIONS = 60;
/** The share of the limit where its search stops. */
const LIMIT_TOLERANCE_SHARE = 1e-12;

/**
 * The rate above `floorRps` where the threads, over the hold and Kingman's wait at that rate, give
 * the same rate, or `floorRps` where that rate is not above it. It is right as the work becomes
 * constant, and low where the work varies.
 */
const getLowVariabilityRps = (
  { threadCount, serverCount, serviceDemandMeanMs, callWaitMeanMs }: ClosedNetwork,
  variabilityRatio: number,
  floorRps: number,
): number => {
  const servers = Math.max(1, Math.round(serverCount));
  const holdMeanMs = serviceDemandMeanMs + callWaitMeanMs;
  const serverRps = (servers / serviceDemandMeanMs) * 1000;
  const boundRps = (Math.min(servers, serverCount) / serviceDemandMeanMs) * 1000;
  const canServeMoreThan = (rps: number): boolean => {
    if (rps >= serverRps) return false;
    const load = rps / serverRps;
    const blocking = erlangBlockingProbability(servers, servers * load);
    const waitShare = blocking / (1 - load * (1 - blocking));
    const waitMs = ((serviceDemandMeanMs * waitShare) / (servers * (1 - load))) * variabilityRatio;
    return (threadCount / (holdMeanMs + waitMs)) * 1000 > rps;
  };
  const range = { low: floorRps, high: Math.min((threadCount / holdMeanMs) * 1000, boundRps) };
  if (range.high <= floorRps || !canServeMoreThan(floorRps)) return floorRps;
  if (canServeMoreThan(range.high)) return range.high;

  const search = { count: 0 };
  while (
    search.count < MAX_LIMIT_BISECTIONS &&
    range.high - range.low > range.high * LIMIT_TOLERANCE_SHARE
  ) {
    search.count += 1;
    const middleRps = (range.low + range.high) / 2;
    if (canServeMoreThan(middleRps)) range.low = middleRps;
    else range.high = middleRps;
  }
  return range.low;
};

/**
 * The most a thread pool serves, in requests a second, with all of its threads held.
 *
 * The product form is exact for exponential work. For work that varies less, Kingman's wait gives
 * a second limit. Each is low where the other is right, so the pool serves the larger. MODEL.md §1.7.
 */
export const getClosedNetworkRps = (network: ClosedNetwork): number => {
  const exponentialRps = getExponentialNetworkRps(network);
  const { variabilityRatio = 1, threadCount, serverCount } = network;
  const isExponentialLimit =
    variabilityRatio >= 1 || threadCount <= serverCount || network.callWaitMeanMs <= 0;
  if (isExponentialLimit) return exponentialRps;
  return getLowVariabilityRps(network, variabilityRatio, exponentialRps);
};

/**
 * How long a request in a full node holds a thread beyond the work it does.
 *
 * Little's law on the thread pool: when each thread is busy, a request holds
 * one for `threads ÷ serviceRps`. A node held by its rate holds them longer than
 * its mean holding time, because the threads outnumber what the rate lets through. A
 * node held by its pool holds them for the mean holding time exactly, so the wait is
 * zero, except where the ceiling sits on a callee's step: there the difference
 * is the part of that callee's queue the walk below the step does not see.
 */
export const getPoolWaitMeanMs = (
  threads: number,
  serviceRps: number,
  holdingTimeMeanMs: number,
): number =>
  threads > 0 && serviceRps > 0
    ? Math.max(0, (threads / serviceRps) * 1000 - holdingTimeMeanMs)
    : 0;

/** The most threads in a pool where a request can wait for one below the pool's limit. */
const WIDEST_POOL_WITH_A_WAIT = 1024;

const ZERO_POOL_WAIT = { poolWaitMeanMs: 0, poolWaitShare: 0 };

export interface PoolWaitMeanAndShare {
  poolWaitMeanMs: number;
  poolWaitShare: number;
}

/**
 * The pool wait of a pool below its limit: its mean, for a thread and then for
 * a server, and the share of the requests that wait for a thread. A
 * flow-equivalent server: with `k` requests in the pool it serves at the rate
 * of the closed network with `k` threads, and the requests above the threads
 * wait in the queue. No wait where the offered rate reaches the most the pool
 * serves, which the full branch of the walk answers.
 */
export const getPoolWait = (
  network: ClosedNetwork,
  { offeredRps, queueCapacityCount }: PoolLoad,
): PoolWaitMeanAndShare => {
  const { threadCount, serverCount, serviceDemandMeanMs, callWaitMeanMs } = network;
  if (threadCount <= 0 || offeredRps <= 0 || serviceDemandMeanMs <= 0) return ZERO_POOL_WAIT;
  // Threads well above the most a single queue at the servers would keep busy
  // never fill, and the wait for a server is then the congestion factor's.
  const serverLoad = Math.min(0.99, (offeredRps * serviceDemandMeanMs) / 1000 / serverCount);
  const busyThreads =
    (offeredRps * (serviceDemandMeanMs / (1 - serverLoad) + callWaitMeanMs)) / 1000;
  if (threadCount > busyThreads + 10 * pow(busyThreads, 0.5) + 10) return ZERO_POOL_WAIT;
  // A pool this wide fills only at its limit: the spread of its busy threads is
  // a small part of it, so below the limit no request waits for a thread.
  if (threadCount > WIDEST_POOL_WITH_A_WAIT) return ZERO_POOL_WAIT;
  const NEGLIGIBLE = 1e-12;
  const TOO_LARGE = 1e250;
  const sums = { held: 0, weight: 1, total: 1, present: 0, isTailNegligible: false };
  while (sums.held < threadCount && !sums.isTailNegligible) {
    sums.held += 1;
    const poolRps = getClosedNetworkRps({ ...network, threadCount: sums.held });
    sums.weight *= offeredRps / poolRps;
    sums.total += sums.weight;
    sums.present += sums.held * sums.weight;
    if (sums.total > TOO_LARGE) {
      sums.weight /= TOO_LARGE;
      sums.total /= TOO_LARGE;
      sums.present /= TOO_LARGE;
    }
    sums.isTailNegligible = offeredRps < poolRps && sums.weight < sums.total * NEGLIGIBLE;
  }
  const answered = { throughputRps: offeredRps, poolWaitShare: 0 };
  if (!sums.isTailNegligible) {
    const ratio = offeredRps / getClosedNetworkRps(network);
    if (ratio >= 1) return ZERO_POOL_WAIT;
    if (Number.isFinite(queueCapacityCount)) {
      const places = { place: 0, weight: sums.weight, waiting: 0 };
      while (places.place < queueCapacityCount) {
        places.place += 1;
        places.waiting += places.weight;
        places.weight *= ratio;
        sums.total += places.weight;
        sums.present += (threadCount + places.place) * places.weight;
      }
      answered.throughputRps = offeredRps * (1 - places.weight / sums.total);
      answered.poolWaitShare = places.waiting / (sums.total - places.weight);
    } else {
      const tail = (sums.weight * ratio) / (1 - ratio);
      sums.total += tail;
      sums.present += threadCount * tail + (sums.weight * ratio) / pow(1 - ratio, 2);
      answered.poolWaitShare = (sums.weight + tail) / sums.total;
    }
  }
  const responseMs =
    answered.throughputRps > 0 ? (sums.present / sums.total / answered.throughputRps) * 1000 : 0;
  return {
    poolWaitMeanMs: Math.max(0, responseMs - serviceDemandMeanMs - callWaitMeanMs),
    poolWaitShare: answered.poolWaitShare,
  };
};

/** Each pool wait of one solve, by the seven numbers that `getPoolWait` reads. */
export type PoolWaits = Map<string, PoolWaitMeanAndShare>;

/**
 * `getPoolWait`, found once for one solve. The numbers are the key as they are, so a hit needs the
 * same doubles, and a −0 is found fresh, because a key cannot tell it from 0.
 */
export const getCachedPoolWait = (
  poolWaits: PoolWaits,
  network: ClosedNetwork,
  load: PoolLoad,
): PoolWaitMeanAndShare => {
  const inputs = [
    network.threadCount,
    network.serverCount,
    network.serviceDemandMeanMs,
    network.callWaitMeanMs,
    network.variabilityRatio ?? 1,
    load.offeredRps,
    load.queueCapacityCount,
  ];
  if (inputs.some((value) => Object.is(value, -0))) return getPoolWait(network, load);

  const key = inputs.join("|");
  const found = poolWaits.get(key);
  if (found !== undefined) return found;
  const poolWait = getPoolWait(network, load);
  poolWaits.set(key, poolWait);
  return poolWait;
};
