// The wait for a thread that the prototype leaves out of a pool wider than 1,024 threads, below
// the limit of the pool. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/wide-pool.ts
//
// `poolWaitBelowLimit` of the prototype gives no wait above 1,024 threads, so this file has its
// own sum, with no queue limit and no cap. Each figure is a share of the hold: the mean wait, and
// the p99 of the wait as the prototype reads it. The pool has no call and as many servers as
// threads, so it is one queue for `threads` servers, and it needs no patch. A pool with fewer
// servers is not measured here.
const OWN_MS = 20;
const THREAD_COUNTS = [512, 1024, 1025, 2048, 4096];
const SHARES_OF_THE_LIMIT = [0.9, 0.95, 0.98, 0.99];
/** The sums are divided down above this, so that they stay inside a double. */
const TOO_LARGE = 1e250;

/** What the pool serves with `held` requests in it, in requests a second. */
const poolRps = (held: number): number => (held / OWN_MS) * 1000;

/** The mean wait for a thread, and the chance of a wait, with `arrivalRps` at a pool with no queue limit. */
const waitFor = (threads: number, arrivalRps: number): { waitMs: number; waitChance: number } => {
  const sums = { weight: 1, total: 1, present: 0 };
  Array.from({ length: threads }, (_, index) => index + 1).forEach((held) => {
    sums.weight *= arrivalRps / poolRps(held);
    sums.total += sums.weight;
    sums.present += held * sums.weight;
    if (sums.total < TOO_LARGE) return;
    sums.weight /= TOO_LARGE;
    sums.total /= TOO_LARGE;
    sums.present /= TOO_LARGE;
  });
  const ratio = arrivalRps / poolRps(threads);
  const tail = (sums.weight * ratio) / (1 - ratio);
  const total = sums.total + tail;
  const present = sums.present + threads * tail + (sums.weight * ratio) / (1 - ratio) ** 2;
  return {
    waitMs: (present / total / arrivalRps) * 1000 - OWN_MS,
    waitChance: (sums.weight + tail) / total,
  };
};

const percentOfHold = (waitMs: number): string => `${((waitMs / OWN_MS) * 100).toFixed(2)}%`;

console.log(
  `threads | ${SHARES_OF_THE_LIMIT.map((share) => `at ${share}: mean, p99`).join(" | ")}`,
);
THREAD_COUNTS.forEach((threads) => {
  const limitRps = poolRps(threads);
  const cells = SHARES_OF_THE_LIMIT.map((share) => {
    const { waitMs, waitChance } = waitFor(threads, limitRps * share);
    const waitP99Ms =
      waitChance > 0.01
        ? Math.max(waitMs, (waitMs / waitChance) * Math.log(100 * waitChance))
        : waitMs;
    return `${percentOfHold(waitMs)}, ${percentOfHold(waitP99Ms)}`;
  });
  console.log(`${String(threads).padStart(7)} | ${cells.join(" | ")}`);
});
