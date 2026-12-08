// The congestion formula of §2 against the event simulation and against the exact M/M/c answer,
// on one node with exponential service and no thread pool. Phase 56.5, step 3. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/erlang-c/against-the-event-simulation.ts
import { parallelQueueingFactor } from "kzkt/simulation/solver/node";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { exactSojournQuantileMs } from "../../../../tests/event-simulation/erlang-c";
import {
  EVENT_SIMULATION_SEED,
  serviceShape,
  simulate,
} from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const MEAN_MS = 10;
const SERVERS = [1, 4, 16, 64];
const LOADS = [0.5, 0.7, 0.8, 0.9];

const signed = (value: number): string => `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
const error = (figure: number, exact: number): string => signed((figure / exact - 1) * 100);

console.log(
  "servers  load | exact p50  p99 | event simulation, against M/M/c at its own mean, p50  p99 | board p50  p99 | formula at the true count p50  p99",
);
for (const servers of SERVERS) {
  for (const load of LOADS) {
    const rpsPerReplica = (servers * 1000) / MEAN_MS;
    const regime: Regime = {
      name: `erlang-c-${String(servers)}-${String(load)}`,
      subject: "control",
      about: "One node with exponential service and no thread pool.",
      services: [
        {
          id: "a",
          component: "compute.app_server",
          replicas: 1,
          params: {
            serviceTimeP50Ms: MEAN_MS * Math.LN2,
            serviceTimeP99Ms: MEAN_MS * Math.log(100),
            rpsPerReplica,
            concurrency: 1_000_000,
          },
          calls: [],
          callOrder: "sequence",
        },
      ],
      rps: rpsPerReplica * load,
      serviceTimes: "exponential",
      seconds: 130,
      warmUpSeconds: 30,
    };
    const exactP50 = exactSojournQuantileMs(servers, load, 0.5, MEAN_MS);
    const exactP99 = exactSojournQuantileMs(servers, load, 0.99, MEAN_MS);
    // The event simulation draws exponential times with the mean of the log-normal through the
    // stated pair, which is 9.66 ms here, so it is checked against M/M/c at its own mean and load.
    const [spec] = regime.services;
    if (!spec) throw new Error("no service");
    const shape = serviceShape(spec);
    const simulatedLoad = (regime.rps * shape.meanMs) / (1000 * shape.servers);
    const simulatedP50 = exactSojournQuantileMs(shape.servers, simulatedLoad, 0.5, shape.meanMs);
    const simulatedP99 = exactSojournQuantileMs(shape.servers, simulatedLoad, 0.99, shape.meanMs);
    const measured = simulate(regime, EVENT_SIMULATION_SEED).get("a");
    const board = solveOnBoard(regime, "fanout").a;
    if (!measured || !board) throw new Error("no answer for a");
    const factor = parallelQueueingFactor(servers, load, 1);
    const formulaP50 = MEAN_MS * Math.LN2 * factor;
    const formulaP99 = MEAN_MS * Math.log(100) * factor;
    console.log(
      [
        String(servers).padStart(7),
        load.toFixed(1).padStart(5),
        `| ${exactP50.toFixed(1).padStart(6)} ${exactP99.toFixed(1).padStart(6)}`,
        `| ${error(measured.p50Ms, simulatedP50).padStart(8)} ${error(measured.p99Ms, simulatedP99).padStart(8)}`,
        `| ${error(board.latencyP50Ms, exactP50).padStart(8)} ${error(board.latencyMs, exactP99).padStart(8)}`,
        `| ${error(formulaP50, exactP50).padStart(8)} ${error(formulaP99, exactP99).padStart(8)}`,
      ].join(" "),
    );
  }
}
