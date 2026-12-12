// The share of the requests that time out behind a cache. Item 27 of `docs/reference/MODEL.md` §8.
// Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/timeout-behind-a-cache.ts
//
// A front calls a CDN with a timeout of 2,000 ms. The CDN answers 90% of the requests and sends the
// rest to an origin that serves 200 rps, so at 4,000 rps the origin is at 200% and its queue is
// full. A miss that the origin serves then takes more than 2,000 ms, so each one times out.
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { eventSimulationComponents } from "../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../tests/event-simulation/simulate";

import type { Regime } from "../../../tests/event-simulation/regimes";
import type { Design } from "kzkt/design/design";

const RPS = 4000;
const TIMEOUT_MS = 2000;
const HIT_RATE = 0.9;
const ORIGIN_RPS = 200;

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

const design: Design = {
  title: "timeout behind a cache",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "front", componentId: "load-balancer", replicas: 1 },
    {
      id: "cdn",
      componentId: "cdn",
      replicas: 1,
      params: { hitRate: HIT_RATE, errorRate: 0 },
    },
    {
      id: "origin",
      componentId: "app-server",
      replicas: 1,
      params: { replicaCapacityRps: ORIGIN_RPS, errorRate: 0 },
    },
  ],
  edges: [
    {
      id: "client->front",
      from: { nodeId: "client" },
      to: { nodeId: "front" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
    },
    {
      id: "front->cdn",
      from: { nodeId: "front" },
      to: { nodeId: "cdn" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
      timeoutMs: { byRequestClass: { default: TIMEOUT_MS } },
    },
    {
      id: "cdn->origin",
      from: { nodeId: "cdn" },
      to: { nodeId: "origin" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
    },
  ],
};

const result = solve(
  {
    design,
    workload: { ...buildDefaultWorkload("client"), rps: RPS },
    registryVersion: "timeout-behind-a-cache",
  },
  { components: eventSimulationComponents },
);
const [front, cdn, origin, frontEdge] = [
  result.nodes.front,
  result.nodes.cdn,
  result.nodes.origin,
  result.edges["front->cdn"],
];
if (!front || !cdn || !origin || !frontEdge) throw new Error("no answer for a node or the edge");

// §3.5: the one log-normal through the p50 and the p99 that the CDN carries.
const STANDARD_NORMAL_P99 = 2.3263478740408408;
const standardNormalTail = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const density = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  const tail =
    density *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? tail : 1 - tail;
};
const sigma = Math.log(cdn.latencyP99Ms / cdn.latencyP50Ms) / STANDARD_NORMAL_P99;
const fittedExceedance = standardNormalTail(Math.log(TIMEOUT_MS / cdn.latencyP50Ms) / sigma);

const regime: Regime = {
  name: "timeout-behind-a-cache",
  subject: "limits",
  about: "A front calls a CDN with a timeout, and the origin behind the CDN is full.",
  services: [
    {
      id: "front",
      component: "load-balancer",
      replicas: 1,
      calls: [{ target: "cdn", probability: 1, count: 1, timeoutMs: TIMEOUT_MS }],
      callOrder: "sequence",
    },
    {
      id: "cdn",
      component: "cdn",
      replicas: 1,
      params: { hitRate: HIT_RATE, errorRate: 0 },
      calls: [{ target: "origin", probability: 1 - HIT_RATE, count: 1, isCacheMiss: true }],
      callOrder: "sequence",
    },
    {
      id: "origin",
      component: "app-server",
      replicas: 1,
      params: { replicaCapacityRps: ORIGIN_RPS, errorRate: 0 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps: RPS,
  seconds: 150,
  warmUpSeconds: 30,
};
const measured = simulate(regime, EVENT_SIMULATION_SEED);
const [measuredFront, measuredOrigin] = [measured.get("front"), measured.get("origin")];
if (!measuredFront || !measuredOrigin) throw new Error("no measure for the front or the origin");

// Each miss that the origin serves is too late, and each one that it refuses fails at once.
const originServedShare = origin.throughputRps / front.offeredRps;
const originRefusedShare = (origin.offeredRps - origin.throughputRps) / front.offeredRps;

console.log(`At ${String(RPS)} rps, the origin is offered ${origin.offeredRps.toFixed(0)} rps.\n`);
console.log("Board:");
console.log(
  `  origin: serves ${origin.throughputRps.toFixed(0)} rps, p50 ${origin.latencyP50Ms.toFixed(0)} ms, p99 ${origin.latencyP99Ms.toFixed(0)} ms`,
);
console.log(
  `  cdn: p50 ${cdn.latencyP50Ms.toFixed(1)} ms, p99 ${cdn.latencyP99Ms.toFixed(0)} ms. One log-normal through the two puts ${percent(fittedExceedance)} above ${String(TIMEOUT_MS)} ms`,
);
console.log(
  `  front -> cdn: times out ${percent(frontEdge.timeoutRate)}. The misses that the origin serves are ${percent(originServedShare)} of the requests`,
);
console.log(
  `  front: fails ${percent(front.errorRate)}. Each served miss late and each refused one failed: ${percent(originServedShare + originRefusedShare)}`,
);
console.log("\nEvent simulation:");
console.log(
  `  origin: offered ${measuredOrigin.offeredRps.toFixed(0)} rps, p50 ${measuredOrigin.p50Ms.toFixed(0)} ms`,
);
console.log(`  front: fails ${percent(measuredFront.errorRate)}`);
