// A call with a timeout and retries into a store near its rate, at a fixed fleet. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-store.ts board
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/retried-store.ts simulate
//
// Two App Servers call one SQL store, with a timeout of 60 ms and three attempts. The store serves
// 4,000 rps, and the board sheds above 90% of that. The pool of the App Servers cannot keep the
// store full when each attempt times out, so the event simulation has no storm here.
//
// `board` solves each level from 3,300 rps to 4,400 rps. `simulate` runs the event simulation at
// five levels, from an empty start and with a stall of the store, and reads both from the same
// second. A timeout and a count of attempts as the next two words change the call.
import { loadComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver/solve";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";
import type { Measured } from "../../../../tests/event-simulation/simulate";
import type { Design } from "kzkt/design/design";

const BOARD_LEVELS_RPS = Array.from({ length: 23 }, (_, index) => 3300 + index * 50);
const SIMULATED_LEVELS_RPS = [3700, 3800, 3900, 4000, 4200];
const SEEDS = Array.from({ length: 3 }, (_, index) => EVENT_SIMULATION_SEED + index);
const SECONDS = 300;
const WARM_UP_SECONDS = 40;
const STALL_FROM_SECOND = 100;
const STALL_SECONDS = 2;
/** Both runs are read from this second, when the queue of the stall is gone. */
const READ_FROM_SECOND = 200;

const [mode = "board", timeoutWord = "60", attemptsWord = "3"] = process.argv.slice(2);
const timeoutMs = Number(timeoutWord);
const attempts = Number(attemptsWord);

const design: Design = {
  schema: "sdc/design@1",
  title: "A retried call with a timeout into a store near its rate",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 2 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [
    { id: "client-api", from: { node: "client" }, to: { node: "api" }, mode: "sync", fanout: 1 },
    {
      id: "api-db",
      from: { node: "api" },
      to: { node: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs,
      ...(attempts > 1 ? { retry: { attempts } } : {}),
    },
  ],
};

const regimeAt = (rps: number, hasStall: boolean): Regime => ({
  name: `retried-store-${rps.toFixed(0)}`,
  subject: "limits",
  about: "A call with a timeout and retries into a store near its rate.",
  services: [
    {
      id: "api",
      component: "compute.app_server",
      replicas: 2,
      params: {},
      calls: [
        {
          target: "db",
          probability: 1,
          count: 1,
          timeoutMs,
          ...(attempts > 1 ? { attempts } : {}),
        },
      ],
      callOrder: "sequence",
    },
    {
      id: "db",
      component: "storage.sql",
      replicas: 1,
      params: {},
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
          serviceId: "db",
          fromSecond: STALL_FROM_SECOND,
          toSecond: STALL_FROM_SECOND + STALL_SECONDS,
        },
      }
    : {}),
});

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const spreadOf = (values: readonly number[], digits = 0): string =>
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

console.log(`Timeout ${String(timeoutMs)} ms, ${String(attempts)} attempts.\n`);

if (mode === "board") {
  const components = loadComponentRegistry();
  BOARD_LEVELS_RPS.forEach((rps) => {
    const result = solve(
      { design, workload: { ...buildDefaultWorkload("client"), rps }, registryVersion: "probe" },
      { components },
    );
    const { api, db } = result.nodes;
    if (!api || !db) throw new Error("the board has no answer");
    console.log(
      `${String(rps).padStart(5)} rps ${result.outcome.padEnd(11)} ${String(result.iterations).padStart(3)} rounds | api ${api.status.padEnd(9)} serves ${api.throughputRps.toFixed(0).padStart(5)} errors ${(api.errorRate * 100).toFixed(1).padStart(5)}% p50 ${api.latencyP50Ms.toFixed(0).padStart(4)} | db ${db.status.padEnd(9)} offered ${db.offeredRps.toFixed(0).padStart(5)} serves ${db.throughputRps.toFixed(0).padStart(5)} p50 ${db.latencyP50Ms.toFixed(1).padStart(6)}`,
    );
  });
} else {
  console.log(
    `${String(SEEDS.length)} seeds of ${String(SECONDS)} s for each level, read from second ${String(READ_FROM_SECOND)}. The stall holds the store from second ${String(STALL_FROM_SECOND)} for ${String(STALL_SECONDS)} s. A figure is the mean, with the least and the most.\n`,
  );
  SIMULATED_LEVELS_RPS.forEach((rps) => {
    const calm = SEEDS.map((seed) => simulate(regimeAt(rps, false), seed));
    const stalled = SEEDS.map((seed) => simulate(regimeAt(rps, true), seed));
    const line = (runs: readonly ReadonlyMap<string, Measured>[]): string =>
      `api answers ${spreadOf(
        runs.map((run) => ratesFrom(serviceOf(run, "api"), READ_FROM_SECOND).answeredRps),
      )} | db offered ${spreadOf(
        runs.map((run) => ratesFrom(serviceOf(run, "db"), READ_FROM_SECOND).offeredRps),
      )}`;

    console.log(`${String(rps)} rps`);
    console.log(
      `   from empty     ${line(calm)}, p50 ${spreadOf(
        calm.map((run) => serviceOf(run, "db").p50Ms),
        1,
      )} over the run`,
    );
    console.log(`   after a stall  ${line(stalled)}`);
  });
}
