import type { ResolvedCapacity } from "./node";

// The Erlang recursions take one step per server, so an unbounded count hangs the solve. At this
// count the wait ratio at the highest load the latency reads, 0.985, is 6.5e-10, so the cap can
// only overstate the wait, and by a negligible amount.
export const MAX_QUEUEING_SERVERS = 100_000;

/** The most places above the servers at which a full buffer refuses a share worth counting. */
const MAX_SHALLOW_BUFFER_COUNT = 64;

/** One replica of a node with a shallow buffer: its servers at work, and the places above them. */
export interface ShallowBuffer {
  serverCount: number;
  /** The threads and the queue, less the servers. */
  bufferCount: number;
}

/**
 * The shallow buffer of a node whose threads and queue leave little room above
 * its servers, or `undefined` where the buffer is deep.
 */
export const computeShallowBuffer = (capacity: ResolvedCapacity): ShallowBuffer | undefined => {
  if (capacity.concurrency <= 0 || capacity.parallelServers <= 0) return undefined;
  const serverCount = Math.max(
    1,
    Math.min(capacity.concurrency, Math.round(capacity.parallelServers), MAX_QUEUEING_SERVERS),
  );
  const bufferCount = capacity.concurrency + capacity.queueDepth - serverCount;
  return Number.isFinite(bufferCount) && bufferCount <= MAX_SHALLOW_BUFFER_COUNT
    ? { serverCount, bufferCount }
    : undefined;
};

/** An M/M/c/K queue at `offeredErlangs`: the share it drops and the mean count that waits. */
const computeFiniteQueueState = (
  { serverCount, bufferCount }: ShallowBuffer,
  offeredErlangs: number,
): { dropShare: number; backlogMeanCount: number } => {
  const TOO_LARGE = 1e250;
  const placeCount = serverCount + bufferCount;
  const sums = { count: 0, weight: 1, total: 1, waiting: 0 };
  while (sums.count < placeCount) {
    sums.count += 1;
    sums.weight *= offeredErlangs / Math.min(sums.count, serverCount);
    sums.total += sums.weight;
    sums.waiting += sums.weight * Math.max(0, sums.count - serverCount);
    if (sums.total > TOO_LARGE) {
      sums.weight /= TOO_LARGE;
      sums.total /= TOO_LARGE;
      sums.waiting /= TOO_LARGE;
    }
  }
  return { dropShare: sums.weight / sums.total, backlogMeanCount: sums.waiting / sums.total };
};

/**
 * The share of what a node is offered that its shallow buffer drops: an M/M/c/K
 * queue, with its servers at work and its threads and queue as the places.
 * `0` where the buffer is deep, which drops nothing below the rate.
 */
export const computeBurstDropShare = (
  capacity: ResolvedCapacity,
  utilisationRatio: number,
): number => {
  const buffer = computeShallowBuffer(capacity);
  if (!buffer) return 0;
  return computeFiniteQueueState(buffer, utilisationRatio * buffer.serverCount).dropShare;
};

/**
 * The mean wait for a server over the mean service time, in a node with a
 * shallow buffer, at the utilisation of the traffic it serves. The offered load
 * that serves it is found by halving, because the share dropped grows with it.
 */
export const computeShallowBufferWaitRatio = (
  buffer: ShallowBuffer,
  servedUtilisationRatio: number,
): number => {
  const servedErlangs = servedUtilisationRatio * buffer.serverCount;
  const bracket = {
    halvings: 0,
    low: servedErlangs,
    high: Math.max(servedErlangs * 2, buffer.serverCount * 4),
  };
  while (bracket.halvings < 40) {
    bracket.halvings += 1;
    const middle = (bracket.low + bracket.high) / 2;
    const { dropShare } = computeFiniteQueueState(buffer, middle);
    if (middle * (1 - dropShare) < servedErlangs) bracket.low = middle;
    else bracket.high = middle;
  }
  const offeredErlangs = (bracket.low + bracket.high) / 2;
  const { dropShare, backlogMeanCount } = computeFiniteQueueState(buffer, offeredErlangs);
  const servedErlangsAtOffered = offeredErlangs * (1 - dropShare);
  return servedErlangsAtOffered > 0 ? backlogMeanCount / servedErlangsAtOffered : 0;
};
