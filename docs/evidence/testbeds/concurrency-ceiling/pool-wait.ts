// The wait for a thread below the ceiling. Item 28 of `docs/reference/MODEL.md` §8. Nothing
// asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/pool-wait.ts
//
// `a` has 15 threads and calls `b` once, so each request holds a thread for its own work and its
// wait on `b`. `b` has room to spare. The board adds a wait for a thread only in a full pool, and
// the event simulation queues each request that finds the 15 threads busy.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const THREADS = 15;

const regimeAt = (rps: number): Regime => ({
  name: `pool-wait-${rps.toFixed(0)}`,
  subject: "limits",
  about: "A caller with 15 threads, below its ceiling.",
  services: [
    {
      id: "a",
      component: "compute.app_server",
      replicas: 1,
      params: { concurrency: THREADS, errorRate: 0 },
      calls: [{ target: "b", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "b",
      component: "compute.app_server",
      replicas: 1,
      params: { serviceTimeP50Ms: 25.7, serviceTimeP99Ms: 93.5, errorRate: 0 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps,
  seconds: 150,
  warmUpSeconds: 30,
});

// The mean hold as §1.7 takes it: the mean of the log-normal through the p50 and the p99 of `a`,
// at a rate low enough to have no congestion.
const STANDARD_NORMAL_P99 = 2.3263478740408408;
const probe = solveOnBoard(regimeAt(10), "fanout").a;
if (!probe) throw new Error("no answer for a");
const sigma = Math.log(probe.latencyMs / probe.latencyP50Ms) / STANDARD_NORMAL_P99;
const meanHoldSeconds = (probe.latencyP50Ms * Math.exp(sigma ** 2 / 2)) / 1000;
const ceilingRps = THREADS / meanHoldSeconds;
console.log(
  `Mean hold ${(meanHoldSeconds * 1000).toFixed(1)} ms, so the ceiling is ${ceilingRps.toFixed(0)} rps.\n`,
);
console.log(
  "  threads in use    rps | board p50    p99  status    | event simulation p50    p99 | board low by  p50    p99",
);

[0.5, 0.8, 0.9, 0.92, 0.95].forEach((share) => {
  const rps = share * ceilingRps;
  const regime = regimeAt(rps);
  const board = solveOnBoard(regime, "fanout").a;
  const measured = simulate(regime, EVENT_SIMULATION_SEED).get("a");
  if (!board || !measured) throw new Error("no answer for a");
  const lowP50 = 1 - board.latencyP50Ms / measured.p50Ms;
  const lowP99 = 1 - board.latencyMs / measured.p99Ms;
  console.log(
    `  ${`${(share * 100).toFixed(0)}%`.padStart(14)} ${rps.toFixed(0).padStart(6)} | ${board.latencyP50Ms.toFixed(0).padStart(9)} ${board.latencyMs.toFixed(0).padStart(6)}  ${board.status.padEnd(9)} | ${measured.p50Ms.toFixed(0).padStart(20)} ${measured.p99Ms.toFixed(0).padStart(6)} | ${`${(lowP50 * 100).toFixed(0)}%`.padStart(16)} ${`${(lowP99 * 100).toFixed(0)}%`.padStart(6)}`,
  );
});
