// Whether the limit of a pool depends on the shape of the service time. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/service-shape.ts
//
// Part 1 is the node of `held-threads.ts` with 10 threads, as the load rises past the limit of its
// pool. It runs once with the log-normal service time of the testbed (a coefficient of variation
// of 0.6) and once with an exponential service time of the same mean. The closed network that
// gives the limit has a product form only where the service time is exponential. Above the limit
// the answered rate is the limit.
//
// Part 2 is the `held-threads` row of the error table, on five seeds and on the seed of the table.
//
// Each figure of part 1 is the mean of five seeds of 900 seconds.
import { measureErrorRows } from "../../../../tests/event-simulation/error-rows";
import { REGIMES } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const MEAN_SERVICE_MS = 30;
const SERVICE_CV = 0.6;
const SERVERS = 4;
const THREADS = 10;
const sigma = Math.sqrt(Math.log(1 + SERVICE_CV ** 2));
const serviceTimeP50Ms = MEAN_SERVICE_MS / Math.exp(sigma ** 2 / 2);
const serviceTimeP99Ms = serviceTimeP50Ms * Math.exp(2.3263478740408408 * sigma);
const replicaCapacityRps = (SERVERS * 1000) / MEAN_SERVICE_MS;
const SEEDS = [11, 23, 37, 41, 59];
const LOADS = [0.8, 0.82, 0.84, 0.86, 0.88, 0.9, 0.95, 1];

const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const regimeAt = (load: number, serviceTimes: "log-normal" | "exponential"): Regime => ({
  name: `service-shape-${serviceTimes}-${String(load)}`,
  subject: "limits",
  about: "Busy servers and a call, with 10 threads.",
  services: [
    {
      id: "a",
      component: "app-server",
      replicas: 1,
      params: { serviceTimeP50Ms, serviceTimeP99Ms, replicaCapacityRps, concurrency: THREADS },
      calls: [{ target: "b", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "b",
      component: "app-server",
      replicas: 4,
      params: { serviceTimeP50Ms: 50, serviceTimeP99Ms: 100 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps: replicaCapacityRps * load,
  seconds: 900,
  warmUpSeconds: 100,
  serviceTimes,
});

const rowAt = (load: number, serviceTimes: "log-normal" | "exponential"): string => {
  const runs = SEEDS.map((seed) => {
    const measured = simulate(regimeAt(load, serviceTimes), seed).get("a");
    if (!measured) throw new Error("no answer for a");
    return measured;
  });
  const answered = meanOf(runs.map((measured) => measured.answeredRps)) / replicaCapacityRps;
  const refused = meanOf(runs.map((measured) => 1 - measured.answeredRps / measured.offeredRps));
  const p50 = meanOf(runs.map((measured) => measured.p50Ms));
  const p99 = meanOf(runs.map((measured) => measured.p99Ms));
  return `${answered.toFixed(3).padStart(8)} ${(refused * 100).toFixed(1).padStart(6)}% ${p50.toFixed(0).padStart(6)} ${p99.toFixed(0).padStart(6)}`;
};

console.log(
  `1. ${String(THREADS)} threads, own work ${String(MEAN_SERVICE_MS)} ms on ${String(SERVERS)} servers. The closed network's limit is 0.838 of the rate.\n`,
);
console.log(
  "   load |  log-normal: answered refused    p50    p99 |  exponential: answered refused    p50    p99",
);
LOADS.forEach((load) =>
  console.log(
    `   ${load.toFixed(2)} |             ${rowAt(load, "log-normal")} |              ${rowAt(load, "exponential")}`,
  ),
);

const heldThreads = REGIMES.find((regime) => regime.name === "held-threads");
if (!heldThreads) throw new Error("no held-threads regime");
console.log("\n2. The held-threads row of the error table on each seed.\n");
console.log("   seed     | answered  errors      p50      p99");
[EVENT_SIMULATION_SEED, ...SEEDS].forEach((seed) =>
  measureErrorRows(heldThreads, seed).forEach((row) =>
    console.log(
      `   ${String(seed).padEnd(8)} | ${(row.answeredPercent ?? Number.NaN).toFixed(2).padStart(8)} ${(row.errorPoints ?? Number.NaN).toFixed(2).padStart(7)} ${(row.p50Percent ?? Number.NaN).toFixed(1).padStart(7)}% ${(row.p99Percent ?? Number.NaN).toFixed(1).padStart(7)}%`,
    ),
  ),
);
