// A thread pool with no more threads than servers, and a node with no queue. Items 24 and 25 of
// `docs/reference/MODEL.md` §8. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/narrow-pool.ts
//
// Part 1: an App Server with 4 threads and a measured service time with a mean of 30 ms, on the
// board and in the event simulation. Part 2: the same server with 36 threads and no queue, on
// the board, beside the congestion that §2 gives for its load.
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { getStretchFactor } from "kzkt/simulation/solver/node";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";
import type { Design } from "kzkt/design/design";

const MEAN_SERVICE_MS = 30;
const SERVICE_CV = 0.6;
const THREADS = 4;
const sigma = Math.sqrt(Math.log(1 + SERVICE_CV ** 2));
const serviceTimeP50Ms = MEAN_SERVICE_MS / Math.exp(sigma ** 2 / 2);
const serviceTimeP99Ms = serviceTimeP50Ms * Math.exp(2.3263478740408408 * sigma);
const replicaCapacityRps = (THREADS * 1000) / MEAN_SERVICE_MS;

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

console.log(
  `Service time ${serviceTimeP50Ms.toFixed(1)} / ${serviceTimeP99Ms.toFixed(1)} ms, rate ${replicaCapacityRps.toFixed(1)} rps.\n`,
);

// ── Part 1: 4 threads ───────────────────────────────────────────────────────────────────────

console.log("1. 4 threads, the default queue of 512. 'refused' is 1 − answered ÷ offered.\n");
console.log("   load   board refused   p50     p99   | event simulation refused   p50     p99");

[0.5, 0.75, 0.9].forEach((load) => {
  const regime: Regime = {
    name: `narrow-pool-${String(load)}`,
    subject: "limits",
    about: "One App Server with 4 threads.",
    services: [
      {
        id: "a",
        component: "app-server",
        replicas: 1,
        params: { serviceTimeP50Ms, serviceTimeP99Ms, concurrency: THREADS, replicaCapacityRps },
        calls: [],
        callOrder: "sequence",
      },
    ],
    rps: replicaCapacityRps * load,
    seconds: 120,
    warmUpSeconds: 30,
  };
  const board = solveOnBoard(regime, "fanout").a;
  const measured = simulate(regime, EVENT_SIMULATION_SEED).get("a");
  if (!board || !measured) throw new Error("no answer for a");
  const boardRefused = 1 - board.throughputRps / board.offeredRps;
  const measuredRefused = 1 - measured.answeredRps / measured.offeredRps;
  console.log(
    `   ${load.toFixed(2)}   ${percent(boardRefused).padStart(13)} ${board.latencyP50Ms.toFixed(0).padStart(6)} ${board.latencyP99Ms.toFixed(0).padStart(7)}   | ${percent(measuredRefused).padStart(24)} ${measured.p50Ms.toFixed(0).padStart(6)} ${measured.p99Ms.toFixed(0).padStart(7)}`,
  );
});

// ── Part 2: no queue ────────────────────────────────────────────────────────────────────────

console.log("\n2. 36 threads and no queue. 'congestion' is what §2 gives at the load.\n");
console.log("   load   p50     p99   congestion");

const components = buildComponentRegistry();
const appServer = components.get("app-server");
if (!appServer) throw new Error("no App Server in the registry");
const noQueue = {
  ...appServer,
  baseline: { ...appServer.baseline, queueCapacity: 0, shedAbove: 1 },
};
const parallelServers = (replicaCapacityRps * serviceTimeP50Ms) / 1000;

[0.5, 0.75, 0.9].forEach((load) => {
  const design: Design = {
    title: "no queue",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      {
        id: "a",
        componentId: "app-server",
        replicas: 1,
        params: {
          serviceTimeP50Ms,
          serviceTimeP99Ms,
          concurrency: THREADS + 32,
          replicaCapacityRps,
        },
      },
    ],
    edges: [
      {
        id: "client->a",
        from: { nodeId: "client" },
        to: { nodeId: "a" },
        mode: "sync",
        fanout: { byRequestClass: { default: 1 } },
      },
    ],
  };
  const result = solve(
    {
      design,
      workload: { ...buildDefaultWorkload("client"), rps: replicaCapacityRps * load },
      registryVersion: "narrow-pool",
    },
    { components: new Map([...components, ["app-server", noQueue]]) },
  );
  const node = result.nodes.a;
  if (!node) throw new Error("no answer for a");
  const congestion = getStretchFactor(parallelServers, load, 1);
  console.log(
    `   ${load.toFixed(2)}   ${node.latencyP50Ms.toFixed(0).padStart(4)} ${node.latencyP99Ms.toFixed(0).padStart(7)}   ${congestion.toFixed(2).padStart(10)}`,
  );
});
