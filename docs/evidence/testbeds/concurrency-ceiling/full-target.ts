// A target that fills before its caller runs out of threads. Item 26 of `docs/reference/MODEL.md`
// §8. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/full-target.ts
//
// `a` has 64 threads, a queue of 64 and a mean service time of 25 ms, and calls `b` once. `b` has
// 6 servers at a mean of 30 ms, 30 threads and a queue of 24, so it holds 54 requests and serves
// 200 rps. Neither sheds before it is full, and neither fails by itself.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { eventSimulationComponents } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";
import type { ComponentDefinition } from "kzkt/registry/component";

const STANDARD_NORMAL_P99 = 2.3263478740408408;

const appServer = eventSimulationComponents.get("app-server");
if (!appServer) throw new Error("no App Server in the registry");

interface Shape {
  id: string;
  replicaCapacityRps: number;
  meanMs: number;
  cv: number;
  queueDepth: number;
  concurrency: number;
}

const toComponent = (shape: Shape): ComponentDefinition => {
  const sigma = Math.sqrt(Math.log(1 + shape.cv ** 2));
  const p50 = shape.meanMs / Math.exp(sigma ** 2 / 2);
  const { parallelServers: _derivedFromTheRate, ...capacity } = appServer.baseline;
  return {
    ...appServer,
    id: shape.id,
    params: [],
    baseline: {
      ...capacity,
      replicaCapacityRps: shape.replicaCapacityRps,
      serviceTimeMs: { p50, p99: p50 * Math.exp(STANDARD_NORMAL_P99 * sigma) },
      queueCapacity: shape.queueDepth,
      concurrency: shape.concurrency,
      shedAbove: 1,
      baseErrorRate: 0,
    },
  };
};

const shapes: Shape[] = [
  {
    id: "testbed.caller",
    replicaCapacityRps: 2560,
    meanMs: 25,
    cv: 0.6,
    queueDepth: 64,
    concurrency: 64,
  },
  {
    id: "testbed.target",
    replicaCapacityRps: 200,
    meanMs: 30,
    cv: 0.7,
    queueDepth: 24,
    concurrency: 30,
  },
];
// The event simulation and the board both read this one registry.
const registry = eventSimulationComponents as Map<string, ComponentDefinition>;
shapes.forEach((shape) => registry.set(shape.id, toComponent(shape)));

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

console.log(
  "'a refuses' is what a refuses at its own door. 'failed' is the share of the requests that\nfail end to end. The latencies are those of a.\n",
);
console.log(
  "  rps | board: a refuses     b offered  failed   p50    p99  a / b status         | event simulation: a refuses     b offered  failed   p50    p99",
);

[150, 225, 300].forEach((rps) => {
  const regime: Regime = {
    name: `full-target-${String(rps)}`,
    subject: "limits",
    about: "A target that fills before its caller runs out of threads.",
    services: [
      {
        id: "a",
        component: "testbed.caller",
        replicas: 1,
        calls: [{ target: "b", probability: 1, count: 1 }],
        callOrder: "sequence",
      },
      { id: "b", component: "testbed.target", replicas: 1, calls: [], callOrder: "sequence" },
    ],
    rps,
    seconds: 150,
    warmUpSeconds: 30,
  };
  const board = solveOnBoard(regime, "fanout");
  const measured = simulate(regime, EVENT_SIMULATION_SEED);
  const [boardA, boardB, measuredA, measuredB] = [
    board.a,
    board.b,
    measured.get("a"),
    measured.get("b"),
  ];
  if (!boardA || !boardB || !measuredA || !measuredB) throw new Error("no answer for a or b");

  const boardTurnedAway = 1 - boardA.throughputRps / boardA.offeredRps;
  // Each request that a admits calls b once, so what a admits is what b is offered.
  const measuredTurnedAway = 1 - measuredB.offeredRps / measuredA.offeredRps;
  console.log(
    `  ${String(rps).padStart(3)} | ${percent(boardTurnedAway).padStart(18)} ${boardB.offeredRps.toFixed(1).padStart(10)} ${percent(boardA.errorRate).padStart(7)} ${boardA.latencyP50Ms.toFixed(0).padStart(5)} ${boardA.latencyP99Ms.toFixed(0).padStart(6)}  ${`${boardA.status} / ${boardB.status}`.padEnd(20)} | ${percent(Math.max(0, measuredTurnedAway)).padStart(29)} ${measuredB.offeredRps.toFixed(1).padStart(10)} ${percent(measuredA.errorRate).padStart(7)} ${measuredA.p50Ms.toFixed(0).padStart(5)} ${measuredA.p99Ms.toFixed(0).padStart(6)}`,
  );
});
