// The wait on parallel calls, and what it does to a thread pool ceiling. Step 2 of phase 56.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/parallel-wait.ts pool 0 0.5 1
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/parallel-wait.ts tree "1 4" "3 3" "3 4"
//
// `pool` runs `held-slots` and `held-slots-parallel` of the event simulation at each correlation
// given. `tree` takes "<calls for each service> <levels below the root>", with an optional timeout
// in ms and a number of attempts. It runs the tree at a load that each service holds, and then
// above the ceiling that the board gives the root. One seed, 25 simulated seconds.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { measureErrorRows } from "../../../../tests/event-simulation/error-rows";
import { REGIMES } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime, ServiceSpec } from "../../../../tests/event-simulation/regimes";

const HEALTHY_RPS = 3000;
const OVERLOAD_RPS = 40_000;
const P99_Z_SCORE = 2.3263478740408408;

const signed = (value: number | undefined): string =>
  value === undefined ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;

const against = (board: number, eventSimulation: number): string =>
  `${signed((board / eventSimulation - 1) * 100)}%`;

/** The mean of a log-normal time with this p50 and p99. */
const meanOfPair = (p50Ms: number, p99Ms: number): number => {
  const sigma = Math.log(p99Ms / p50Ms) / P99_Z_SCORE;

  return p50Ms * Math.exp((sigma * sigma) / 2);
};

const runPool = (correlation: number): void => {
  REGIMES.filter(({ name }) => name === "held-slots" || name === "held-slots-parallel").forEach(
    (regime) => {
      measureErrorRows({ ...regime, correlation }, EVENT_SIMULATION_SEED).forEach((row) => {
        console.log(
          `correlation ${String(correlation)}, ${row.design}: answered ${signed(row.answeredPercent)}%, errors ${signed(row.errorPoints)} points, p50 ${signed(row.p50Percent)}%, p99 ${signed(row.p99Percent)}%`,
        );
      });
    },
  );
};

const treeOf = (
  callsForEach: number,
  levels: number,
  timeoutMs: number,
  attempts: number,
): ServiceSpec[] => {
  const serviceCount = Array.from(
    { length: levels + 1 },
    (_, level) => callsForEach ** level,
  ).reduce((sum, count) => sum + count, 0);

  return Array.from({ length: serviceCount }, (_, index) => ({
    id: `n${String(index)}`,
    component: index % 3 === 0 ? "storage.nosql" : "compute.app_server",
    replicas: 4,
    calls: Array.from({ length: callsForEach }, (_, child) => callsForEach * index + child + 1)
      .filter((child) => child < serviceCount)
      .map((child) => ({
        target: `n${String(child)}`,
        probability: 1,
        count: 1,
        ...(timeoutMs > 0 ? { timeoutMs } : {}),
        ...(attempts > 1 ? { attempts } : {}),
      })),
    callOrder: "parallel",
  }));
};

const runTree = (spec: string): void => {
  const [callsForEach = 1, levels = 1, timeoutMs = 0, attempts = 1] = spec.split(" ").map(Number);
  const services = treeOf(callsForEach, levels, timeoutMs, attempts);
  const regimeAt = (rps: number): Regime => ({
    name: "tree",
    subject: "limits",
    about: "",
    services,
    rps,
    seconds: 25,
    warmUpSeconds: 5,
  });
  const rootOf = (rps: number) => {
    const board = solveOnBoard(regimeAt(rps), "fanout").n0;
    const eventSimulation = simulate(regimeAt(rps), EVENT_SIMULATION_SEED).get("n0");
    if (!board || !eventSimulation) throw new Error("the tree has no root");

    return { board, eventSimulation };
  };

  const healthy = rootOf(HEALTHY_RPS);
  const boardMeanMs = meanOfPair(healthy.board.latencyP50Ms, healthy.board.latencyMs);
  const eventSimulationMeanMs = meanOfPair(
    healthy.eventSimulation.p50Ms,
    healthy.eventSimulation.p99Ms,
  );
  const boardCeilingRps = solveOnBoard(regimeAt(OVERLOAD_RPS), "fanout").n0?.throughputRps ?? 0;
  const offeredRps = Math.round(boardCeilingRps * 1.4);
  const eventSimulationAnsweredRps = simulate(regimeAt(offeredRps), EVENT_SIMULATION_SEED).get(
    "n0",
  )?.answeredRps;

  console.log(
    `${String(callsForEach)} calls for each service, ${String(levels)} levels, ${String(services.length)} services`,
  );
  console.log(
    `  at ${String(HEALTHY_RPS)} rps, root: p50 ${against(healthy.board.latencyP50Ms, healthy.eventSimulation.p50Ms)}, p99 ${against(healthy.board.latencyMs, healthy.eventSimulation.p99Ms)}, mean of the pair ${against(boardMeanMs, eventSimulationMeanMs)} (board ${boardMeanMs.toFixed(1)} ms, event simulation ${eventSimulationMeanMs.toFixed(1)} ms)`,
  );
  console.log(
    `  above the ceiling, root: board ${boardCeilingRps.toFixed(0)} rps, event simulation ${(eventSimulationAnsweredRps ?? 0).toFixed(0)} rps of ${String(offeredRps)} offered, ${against(boardCeilingRps, eventSimulationAnsweredRps ?? 0)}`,
  );
};

const [command, ...rest] = process.argv.slice(2);
if (command === "pool" && rest.length > 0) rest.map(Number).forEach(runPool);
else if (command === "tree" && rest.length > 0) rest.forEach(runTree);
else throw new Error('usage: parallel-wait.ts pool <correlation>... | tree "<calls> <levels>"...');
