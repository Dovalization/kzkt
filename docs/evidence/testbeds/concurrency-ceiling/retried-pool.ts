// A call with retries into a pool near its limit. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts board
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts simulate
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts simulate no-retry
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts simulate budget
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts lifetime
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts simulate retry rate
//
// `board` prints the board in steps of 1% of the limit. `simulate` prints the board and the event
// simulation at eight levels, and it takes minutes. `no-retry` gives the call 1 attempt, and
// `budget` gives its 3 attempts a retry budget of 0.1. Those two run at four of the levels.
// `board` takes the same two words. `lifetime` gives the second where each seed leaves the healthy
// state with no stall, at four levels below the limit.
//
// `rate` as a third word gives `mid` 512 threads, so its rate fills before its pool. The levels
// are then shares of that rate, 3,000 rps, and each retry policy runs at the same five.
//
// `front` calls `mid` with 3 attempts and a timeout of 57 ms, and `mid` calls `leaf`. `mid` has 64
// threads. Its own work has a mean of 14.1 ms and `leaf` takes 12 ms each time, so `mid` holds a
// thread for 26.1 ms and its pool has a limit of 2,452 rps, at 82% of its rate. The timeout is
// the p99 of `mid` with no wait, so 1% of the calls go past it in an empty pool. `front` has 192
// threads and uses 99 of them at that limit.
//
// The shape is the root of the retried bench tree and its first App Server, at one eighth of the
// threads. `leaf` takes a fixed time for two reasons. The board and the event simulation then
// give `mid` the same p50 and the same p99 in an empty pool. And each attempt is independent in
// both, which a correlation between the services does not allow.
//
// A second run of each level stalls `mid` for 2 seconds, and it shows if the chain comes back.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";
import type { Measured } from "../../../../tests/event-simulation/simulate";

const STANDARD_NORMAL_P99 = 2.3263478740408408;
const OWN_WORK_P50_MS = 12;
const OWN_WORK_P99_MS = 45;
const LEAF_MS = 12;
const MID_THREADS_AT_A_POOL_LIMIT = 64;
const MID_THREADS_AT_A_RATE_LIMIT = 512;
const APP_SERVER_RATE_RPS = 3000;
const FRONT_THREADS_PER_REPLICA = 96;

const ownWorkSpread = Math.log(OWN_WORK_P99_MS / OWN_WORK_P50_MS) / STANDARD_NORMAL_P99;
const ownWorkMeanMs = OWN_WORK_P50_MS * Math.exp(ownWorkSpread ** 2 / 2);
const midHoldMeanMs = ownWorkMeanMs + LEAF_MS;

const SIMULATED_SHARES = [0.85, 0.9, 0.94, 0.97, 1, 1.03, 1.08, 1.15];
const CONTROL_SHARES = [0.9, 0.97, 1.03, 1.15];
const RATE_SHARES = [0.86, 0.9, 0.93, 0.96, 1.03];
const LIFETIME_SHARES = [0.86, 0.88, 0.9, 0.92];
const BOARD_SHARES = Array.from({ length: 41 }, (_, index) => 0.8 + index * 0.01);
const SEEDS = Array.from({ length: 5 }, (_, index) => EVENT_SIMULATION_SEED + index);
const SECONDS = 300;
const WARM_UP_SECONDS = 60;
const STALL_FROM_SECOND = 100;
const STALL_SECONDS = 2;
/** The run with a stall is read from this second, when the queue of the stall is gone. */
const READ_AFTER_STALL_FROM_SECOND = 200;

const RETRY_POLICIES = {
  retry: { attempts: 3 },
  "no-retry": {},
  budget: { attempts: 3, retryBudget: 0.1 },
} as const;
type RetryPolicyName = keyof typeof RETRY_POLICIES;

const [mode = "board", policyName = "retry", limitName = "pool"] = process.argv.slice(2);
if (!(policyName in RETRY_POLICIES)) throw new Error(`no retry policy ${policyName}`);
if (limitName !== "pool" && limitName !== "rate") throw new Error(`no limit ${limitName}`);
const retryPolicy = RETRY_POLICIES[policyName as RetryPolicyName];
const isRateLimit = limitName === "rate";
const midThreads = isRateLimit ? MID_THREADS_AT_A_RATE_LIMIT : MID_THREADS_AT_A_POOL_LIMIT;
/** The rate where `mid` fills: the limit of its pool, or its rate where the pool is wide. */
const midLimitRps = isRateLimit
  ? APP_SERVER_RATE_RPS
  : MID_THREADS_AT_A_POOL_LIMIT / (midHoldMeanMs / 1000);
const controlShares = policyName === "retry" ? SIMULATED_SHARES : CONTROL_SHARES;
const simulatedShares = isRateLimit ? RATE_SHARES : controlShares;

const regimeAt = (rps: number, hasStall: boolean): Regime => ({
  name: `retried-pool-${rps.toFixed(0)}`,
  subject: "limits",
  about: "A call with retries into a pool near its limit.",
  services: [
    {
      id: "front",
      component: "compute.app_server",
      replicas: 2,
      params: { concurrency: FRONT_THREADS_PER_REPLICA, errorRate: 0 },
      calls: [
        {
          target: "mid",
          probability: 1,
          count: 1,
          timeoutMs: OWN_WORK_P99_MS + LEAF_MS,
          ...retryPolicy,
        },
      ],
      callOrder: "sequence",
    },
    {
      id: "mid",
      component: "compute.app_server",
      replicas: 1,
      params: { concurrency: midThreads, errorRate: 0 },
      calls: [{ target: "leaf", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "leaf",
      component: "compute.app_server",
      replicas: 2,
      params: { serviceTimeP50Ms: LEAF_MS, serviceTimeP99Ms: LEAF_MS, errorRate: 0 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps,
  seconds: SECONDS,
  warmUpSeconds: WARM_UP_SECONDS,
  ...(hasStall
    ? {
        stall: {
          serviceId: "mid",
          fromSecond: STALL_FROM_SECOND,
          toSecond: STALL_FROM_SECOND + STALL_SECONDS,
        },
      }
    : {}),
});

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const spreadOf = (values: readonly number[], digits: number): string =>
  `${meanOf(values).toFixed(digits)} [${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)}]`;

const serviceOf = (run: ReadonlyMap<string, Measured>, serviceId: string): Measured => {
  const measured = run.get(serviceId);
  if (!measured) throw new Error(`the run has no ${serviceId}`);
  return measured;
};

/** The rates of a service from a second of the run, by the second that each request arrived in. */
const ratesFrom = (measured: Measured, fromSecond: number) => {
  const buckets = measured.timeline.filter((bucket) => bucket.second >= fromSecond);
  return {
    offeredRps: meanOf(buckets.map((bucket) => bucket.offeredRps)),
    answeredRps: meanOf(buckets.map((bucket) => bucket.offeredRps * bucket.answeredShare)),
  };
};

const boardLine = (rps: number): string => {
  const { front, mid } = solveOnBoard(regimeAt(rps, false), "fanout");
  if (!front || !mid) throw new Error("the board has no answer");
  const answeredRps = front.offeredRps * (1 - front.errorRate);
  return `front ${front.status.padEnd(9)} answers ${answeredRps.toFixed(0).padStart(5)} | mid ${mid.status.padEnd(9)} offered ${mid.offeredRps.toFixed(0).padStart(5)}, ${(mid.offeredRps / front.offeredRps).toFixed(3)} for each request, p50 ${mid.latencyP50Ms.toFixed(1).padStart(5)} p99 ${mid.latencyMs.toFixed(1).padStart(6)}`;
};

console.log(
  isRateLimit
    ? `mid has ${String(midThreads)} threads, so its rate of ${midLimitRps.toFixed(0)} rps fills before its pool. Retry policy: ${policyName}.\n`
    : `mid holds a thread for ${midHoldMeanMs.toFixed(1)} ms, so its pool has a limit of ${midLimitRps.toFixed(0)} rps. Retry policy: ${policyName}.\n`,
);

if (mode === "lifetime") {
  console.log(
    `For each seed, the second where front first answers less than half of the requests of 5 seconds. A dash is a run of ${String(SECONDS)} s with no such second.\n`,
  );
  LIFETIME_SHARES.forEach((share) => {
    const rps = share * midLimitRps;
    const firstStormSeconds = SEEDS.map((seed) => {
      const front = serviceOf(simulate(regimeAt(rps, false), seed), "front");
      const firstStorm = front.timeline.find((bucket) => bucket.answeredShare < 0.5);
      return (firstStorm === undefined ? "-" : String(firstStorm.second)).padStart(4);
    });
    console.log(
      `${(share * 100).toFixed(0).padStart(4)}% ${rps.toFixed(0).padStart(5)} rps | ${firstStormSeconds.join(" ")}`,
    );
  });
} else if (mode !== "simulate") {
  BOARD_SHARES.forEach((share) => {
    const rps = share * midLimitRps;
    console.log(
      `${(share * 100).toFixed(0).padStart(4)}% ${rps.toFixed(0).padStart(5)} rps | ${boardLine(rps)}`,
    );
  });
} else {
  console.log(
    `${String(SEEDS.length)} seeds of ${String(SECONDS)} s for each level. A figure is the mean, with the least and the most.\n`,
  );
  simulatedShares.forEach((share) => {
    const rps = share * midLimitRps;
    const calm = SEEDS.map((seed) => simulate(regimeAt(rps, false), seed));
    const afterStall = SEEDS.map((seed) => simulate(regimeAt(rps, true), seed)).map((run) => ({
      front: ratesFrom(serviceOf(run, "front"), READ_AFTER_STALL_FROM_SECOND),
      mid: ratesFrom(serviceOf(run, "mid"), READ_AFTER_STALL_FROM_SECOND),
    }));

    console.log(`${(share * 100).toFixed(0)}% of the limit, ${rps.toFixed(0)} rps`);
    console.log(`   board             ${boardLine(rps)}`);
    console.log(
      `   event simulation  front answers ${spreadOf(
        calm.map((run) => serviceOf(run, "front").answeredRps),
        0,
      )} | mid offered ${spreadOf(
        calm.map((run) => serviceOf(run, "mid").offeredRps),
        0,
      )}, ${spreadOf(
        calm.map((run) => serviceOf(run, "mid").offeredRps / serviceOf(run, "front").offeredRps),
        3,
      )} for each request, p50 ${spreadOf(
        calm.map((run) => serviceOf(run, "mid").p50Ms),
        1,
      )} p99 ${spreadOf(
        calm.map((run) => serviceOf(run, "mid").p99Ms),
        1,
      )}`,
    );
    console.log(
      `   after a stall     front answers ${spreadOf(
        afterStall.map((rates) => rates.front.answeredRps),
        0,
      )} | mid offered ${spreadOf(
        afterStall.map((rates) => rates.mid.offeredRps),
        0,
      )}, from second ${String(READ_AFTER_STALL_FROM_SECOND)}`,
    );
  });
}
