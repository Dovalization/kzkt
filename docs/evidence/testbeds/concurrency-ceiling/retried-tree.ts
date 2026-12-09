// The retried bench tree of 13 nodes, at one eighth of the threads. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-tree.ts board
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-tree.ts simulate
//
// `board` prints the board in steps of 1% of the limit. `simulate` prints the board and the event
// simulation at five levels, and it takes minutes.
//
// The tree is `retriedTree(13)` of `tests/bench/designs.ts`: `n0` calls `n1`, `n2` and `n3`, and
// each of those calls three more. A node is a NoSQL store where its index divides by 3, and an
// App Server where it does not. Each node has 4 replicas. Each call has a timeout of 200 ms and
// 3 attempts, and the calls of a node go in parallel. An App Server has 16 threads and a NoSQL
// store 32, which is one eighth of the registry. No node fails by itself, so each failure comes
// from a limit.
//
// `n1` and `n2` are the same: an App Server that calls two App Servers and a NoSQL store. Their
// pools fill first. The limit is the threads of `n1` over its mean hold, and the event simulation
// measures that hold at a quiet load. `retried-pool.ts` is the same root and the same first App
// Server, as a chain.
//
// A second run of each level stalls `n1` for 2 seconds, and it shows if the tree comes back.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime, ServiceSpec } from "../../../../tests/event-simulation/regimes";
import type { Measured } from "../../../../tests/event-simulation/simulate";

const NODE_COUNT = 13;
const CALLS_FOR_EACH_NODE = 3;
const REPLICAS = 4;
const APP_SERVER_THREADS = 16;
const NOSQL_THREADS = 32;
const TIMEOUT_MS = 200;
const ATTEMPTS = 3;

const QUIET_RPS = 300;
const QUIET_SECONDS = 120;
const QUIET_WARM_UP_SECONDS = 20;

const SIMULATED_SHARES = [0.85, 0.9, 0.95, 1, 1.05];
const BOARD_SHARES = Array.from({ length: 41 }, (_, index) => 0.8 + index * 0.01);
const SEEDS = Array.from({ length: 5 }, (_, index) => EVENT_SIMULATION_SEED + index);
const SECONDS = 300;
const WARM_UP_SECONDS = 60;
const STALL_FROM_SECOND = 100;
const STALL_SECONDS = 2;
/** The run with a stall is read from this second, when the queue of the stall is gone. */
const READ_AFTER_STALL_FROM_SECOND = 200;

const isNoSqlStore = (index: number): boolean => index % CALLS_FOR_EACH_NODE === 0;
const nodeId = (index: number): string => `n${String(index)}`;

const services: ServiceSpec[] = Array.from({ length: NODE_COUNT }, (_, index) => ({
  id: nodeId(index),
  component: isNoSqlStore(index) ? "storage.nosql" : "compute.app_server",
  replicas: REPLICAS,
  params: {
    concurrency: isNoSqlStore(index) ? NOSQL_THREADS : APP_SERVER_THREADS,
    errorRate: 0,
  },
  calls: Array.from(
    { length: CALLS_FOR_EACH_NODE },
    (_, child) => CALLS_FOR_EACH_NODE * index + child + 1,
  )
    .filter((child) => child < NODE_COUNT)
    .map((child) => ({
      target: nodeId(child),
      probability: 1,
      count: 1,
      timeoutMs: TIMEOUT_MS,
      attempts: ATTEMPTS,
    })),
  callOrder: "parallel",
}));

const regimeAt = (
  rps: number,
  seconds: number,
  warmUpSeconds: number,
  hasStall: boolean,
): Regime => ({
  name: `retried-tree-${rps.toFixed(0)}`,
  subject: "limits",
  about: "The retried bench tree of 13 nodes, at one eighth of the threads.",
  services,
  rps,
  seconds,
  warmUpSeconds,
  ...(hasStall
    ? {
        stall: {
          serviceId: "n1",
          fromSecond: STALL_FROM_SECOND,
          toSecond: STALL_FROM_SECOND + STALL_SECONDS,
        },
      }
    : {}),
});

const serviceOf = (run: ReadonlyMap<string, Measured>, serviceId: string): Measured => {
  const measured = run.get(serviceId);
  if (!measured) throw new Error(`the run has no ${serviceId}`);
  return measured;
};

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const spreadOf = (values: readonly number[], digits: number): string =>
  `${meanOf(values).toFixed(digits)} [${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)}]`;

/** The rates of a service from a second of the run, by the second that each request arrived in. */
const ratesFrom = (measured: Measured, fromSecond: number) => {
  const buckets = measured.timeline.filter((bucket) => bucket.second >= fromSecond);
  return {
    offeredRps: meanOf(buckets.map((bucket) => bucket.offeredRps)),
    answeredRps: meanOf(buckets.map((bucket) => bucket.offeredRps * bucket.answeredShare)),
  };
};

const quietRun = simulate(
  regimeAt(QUIET_RPS, QUIET_SECONDS, QUIET_WARM_UP_SECONDS, false),
  EVENT_SIMULATION_SEED,
);
const firstAppServerHoldMs = serviceOf(quietRun, "n1").meanMs;
const firstAppServerThreads = APP_SERVER_THREADS * REPLICAS;
const limitRps = firstAppServerThreads / (firstAppServerHoldMs / 1000);

const boardLine = (rps: number): string => {
  const {
    n0: root,
    n1: first,
    n2: second,
  } = solveOnBoard(regimeAt(rps, SECONDS, WARM_UP_SECONDS, false), "fanout");
  if (!root || !first || !second) throw new Error("the board has no answer");
  const answeredRps = root.offeredRps * (1 - root.errorRate);
  return `n0 ${root.status.padEnd(9)} answers ${answeredRps.toFixed(0).padStart(5)} | n1 ${first.status.padEnd(9)} offered ${first.offeredRps.toFixed(0).padStart(5)}, ${(first.offeredRps / root.offeredRps).toFixed(3)} for each request, p50 ${first.latencyP50Ms.toFixed(1)} p99 ${first.latencyMs.toFixed(1)} | n2 ${second.status.padEnd(9)} offered ${second.offeredRps.toFixed(0).padStart(5)}`;
};

console.log(
  `n1 holds a thread for ${firstAppServerHoldMs.toFixed(1)} ms at ${String(QUIET_RPS)} rps in the event simulation, so its pool of ${String(firstAppServerThreads)} threads has a limit of ${limitRps.toFixed(0)} rps.\n`,
);

const [mode = "board"] = process.argv.slice(2);

if (mode !== "simulate") {
  BOARD_SHARES.forEach((share) => {
    const rps = share * limitRps;
    console.log(
      `${(share * 100).toFixed(0).padStart(4)}% ${rps.toFixed(0).padStart(5)} rps | ${boardLine(rps)}`,
    );
  });
} else {
  console.log(
    `${String(SEEDS.length)} seeds of ${String(SECONDS)} s for each level. A figure is the mean, with the least and the most.\n`,
  );
  SIMULATED_SHARES.forEach((share) => {
    const rps = share * limitRps;
    const calm = SEEDS.map((seed) =>
      simulate(regimeAt(rps, SECONDS, WARM_UP_SECONDS, false), seed),
    );
    const afterStall = SEEDS.map((seed) =>
      simulate(regimeAt(rps, SECONDS, WARM_UP_SECONDS, true), seed),
    ).map((run) => ({
      root: ratesFrom(serviceOf(run, "n0"), READ_AFTER_STALL_FROM_SECOND),
      first: ratesFrom(serviceOf(run, "n1"), READ_AFTER_STALL_FROM_SECOND),
    }));

    console.log(`${(share * 100).toFixed(0)}% of the limit, ${rps.toFixed(0)} rps`);
    console.log(`   board             ${boardLine(rps)}`);
    console.log(
      `   event simulation  n0 answers ${spreadOf(
        calm.map((run) => serviceOf(run, "n0").answeredRps),
        0,
      )} | n1 offered ${spreadOf(
        calm.map((run) => serviceOf(run, "n1").offeredRps),
        0,
      )}, ${spreadOf(
        calm.map((run) => serviceOf(run, "n1").offeredRps / serviceOf(run, "n0").offeredRps),
        3,
      )} for each request, p50 ${spreadOf(
        calm.map((run) => serviceOf(run, "n1").p50Ms),
        1,
      )} p99 ${spreadOf(
        calm.map((run) => serviceOf(run, "n1").p99Ms),
        1,
      )} | n2 offered ${spreadOf(
        calm.map((run) => serviceOf(run, "n2").offeredRps),
        0,
      )}`,
    );
    console.log(
      `   after a stall     n0 answers ${spreadOf(
        afterStall.map((rates) => rates.root.answeredRps),
        0,
      )} | n1 offered ${spreadOf(
        afterStall.map((rates) => rates.first.offeredRps),
        0,
      )}, from second ${String(READ_AFTER_STALL_FROM_SECOND)}`,
    );
  });
}
