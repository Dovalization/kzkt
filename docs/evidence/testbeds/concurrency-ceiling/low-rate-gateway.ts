// A gateway whose rate gives it a part of a server, in front of an App Server. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/low-rate-gateway.ts board
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/low-rate-gateway.ts simulate
//
// `board` prints the board at eight shares of each rate. `simulate` adds the event simulation
// at each rate below 1,000 rps.
//
// The work of the gateway has a mean of 6.9 ms, so a rate of 200 rps gives it 1.37 servers. Its
// 4,096 threads never fill at these rates, so nothing but the rate limits the gateway.
//
// The event simulation gives a service a whole number of servers, and one server serves 146 rps
// here. Its gateway then serves 146 rps at a rate of 100 or 200 rps, 292 rps at a rate of 350 rps
// and 437 rps at a rate of 500 rps. So it does not measure the rate that the design states.
import { resolveCapacity } from "kzkt/simulation/solver";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { eventSimulationComponents, toNode } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime, ServiceSpec } from "../../../../tests/event-simulation/regimes";

const GATEWAY_RATES_RPS = [100, 200, 350, 500, 1000];
const HIGHEST_SIMULATED_RATE_RPS = 500;
const SHARES_OF_THE_RATE = [0.3, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 0.95];
const SECONDS = 330;
const WARM_UP_SECONDS = 30;

const [mode = "board"] = process.argv.slice(2);
if (mode !== "board" && mode !== "simulate") throw new Error(`no mode ${mode}`);

const gatewayAt = (rateRps: number): ServiceSpec => ({
  id: "gateway",
  component: "net.api_gateway",
  replicas: 1,
  params: { rpsPerReplica: rateRps, errorRate: 0 },
  calls: [{ target: "api", probability: 1, count: 1 }],
  callOrder: "sequence",
});

const regimeAt = (rateRps: number, shareOfTheRate: number): Regime => ({
  name: `low-rate-gateway-${String(rateRps)}`,
  subject: "limits",
  about: "A gateway with a low rate calls an App Server.",
  services: [
    gatewayAt(rateRps),
    {
      id: "api",
      component: "compute.app_server",
      replicas: 1,
      params: { errorRate: 0 },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps: rateRps * shareOfTheRate,
  seconds: SECONDS,
  warmUpSeconds: WARM_UP_SECONDS,
});

const serversAt = (rateRps: number): number => {
  const gateway = gatewayAt(rateRps);
  const component = eventSimulationComponents.get(gateway.component);
  if (!component) throw new Error(`the registry has no ${gateway.component}`);

  return resolveCapacity(toNode(gateway), component).parallelServers;
};

const figures = (errorRate: number, p50Ms: number, p99Ms: number): string =>
  `errors ${(errorRate * 100).toFixed(1).padStart(5)}%  p50 ${p50Ms.toFixed(0).padStart(6)}  p99 ${p99Ms.toFixed(0).padStart(6)}`;

GATEWAY_RATES_RPS.forEach((rateRps) => {
  const serverCount = serversAt(rateRps);
  const simulatedRps = (Math.max(1, Math.round(serverCount)) / serverCount) * rateRps;
  console.log(
    `\na rate of ${String(rateRps)} rps: ${serverCount.toFixed(2)} servers on the board, and the event simulation serves ${simulatedRps.toFixed(0)} rps`,
  );
  SHARES_OF_THE_RATE.forEach((shareOfTheRate) => {
    const regime = regimeAt(rateRps, shareOfTheRate);
    const board = solveOnBoard(regime, "fanout").gateway;
    if (!board) throw new Error("the board has no gateway");
    const boardLine = `${String(Math.round(shareOfTheRate * 100)).padStart(4)}%  board ${board.status.padEnd(9)} ${figures(board.errorRate, board.latencyP50Ms, board.latencyMs)}`;
    if (mode === "board" || rateRps > HIGHEST_SIMULATED_RATE_RPS) {
      console.log(boardLine);
      return;
    }
    const measured = simulate(regime, EVENT_SIMULATION_SEED).get("gateway");
    if (!measured) throw new Error("the event simulation has no gateway");
    console.log(
      `${boardLine}  | event simulation ${figures(measured.errorRate, measured.p50Ms, measured.p99Ms)}`,
    );
  });
});
