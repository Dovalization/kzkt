// A node with busy servers that also holds its threads on a call. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/held-threads.ts
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/held-threads.ts board
//
// `a` is an App Server with 4 servers and a mean service time of 30 ms. Each request then calls
// `b`, which is wide and takes a mean of 52.6 ms. So a thread is held for 82.6 ms with no wait,
// and both limits of `a` are near together: its servers and its threads.
//
// Part 1: each count of threads at 0.75 and 0.9 of the rate. Part 2: 10 threads as the load
// rises, with the share of the threads that the requests hold before any wait. Part 3: the most
// that each pool can serve, as the throughput of a closed network of that many requests. Each
// request takes its turn at the servers and then at the call. The network has a product form
// where the service times are exponential.
//
// Each figure of the event simulation is the mean of five seeds of 900 seconds.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const MEAN_SERVICE_MS = 30;
const SERVICE_CV = 0.6;
const SERVERS = 4;
const CALL_P50_MS = 50;
const CALL_P99_MS = 100;
const sigma = Math.sqrt(Math.log(1 + SERVICE_CV ** 2));
const serviceTimeP50Ms = MEAN_SERVICE_MS / Math.exp(sigma ** 2 / 2);
const serviceTimeP99Ms = serviceTimeP50Ms * Math.exp(2.3263478740408408 * sigma);
const callSigma = Math.log(CALL_P99_MS / CALL_P50_MS) / 2.3263478740408408;
const meanCallMs = CALL_P50_MS * Math.exp(callSigma ** 2 / 2);
const replicaCapacityRps = (SERVERS * 1000) / MEAN_SERVICE_MS;
const SEEDS = [11, 23, 37, 41, 59];
const isBoardOnly = process.argv[2] === "board";

const padded = (value: number, width = 5): string => value.toFixed(0).padStart(width);
const percent = (share: number): string => `${(share * 100).toFixed(1).padStart(5)}%`;
const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const rowFor = (threads: number, load: number): string => {
  const regime: Regime = {
    name: `held-threads-${String(threads)}-${String(load)}`,
    subject: "limits",
    about: "Busy servers and a call.",
    services: [
      {
        id: "a",
        component: "app-server",
        replicas: 1,
        params: { serviceTimeP50Ms, serviceTimeP99Ms, replicaCapacityRps, concurrency: threads },
        calls: [{ target: "b", probability: 1, count: 1 }],
        callOrder: "sequence",
      },
      {
        id: "b",
        component: "app-server",
        replicas: 4,
        params: { serviceTimeP50Ms: CALL_P50_MS, serviceTimeP99Ms: CALL_P99_MS },
        calls: [],
        callOrder: "sequence",
      },
    ],
    rps: replicaCapacityRps * load,
    seconds: 900,
    warmUpSeconds: 100,
  };
  const board = solveOnBoard(regime, "fanout").a;
  if (!board) throw new Error("no answer for a");
  const threadsHeld = (regime.rps * (MEAN_SERVICE_MS + meanCallMs)) / 1000 / threads;
  const boardText = `${percent(threadsHeld)} | ${percent(1 - board.throughputRps / board.offeredRps)} ${padded(board.latencyP50Ms)} ${padded(board.latencyP99Ms)} ${board.status.padEnd(9)}`;
  if (isBoardOnly) return boardText;

  const runs = SEEDS.map((seed) => {
    const measured = simulate(regime, seed).get("a");
    if (!measured) throw new Error("no answer for a");
    return measured;
  });
  const refused = meanOf(runs.map((measured) => 1 - measured.answeredRps / measured.offeredRps));
  return `${boardText} | ${percent(refused)} ${padded(meanOf(runs.map((measured) => measured.p50Ms)))} ${padded(meanOf(runs.map((measured) => measured.p99Ms)))}`;
};

const HEADING =
  "   load threads   held | board refused   p50   p99 status    | event simulation refused   p50   p99";

console.log(
  `Own work ${MEAN_SERVICE_MS.toFixed(1)} ms on ${String(SERVERS)} servers, a call of ${meanCallMs.toFixed(1)} ms, rate ${replicaCapacityRps.toFixed(1)} rps.`,
);

console.log(`\n1. Each count of threads.\n\n${HEADING}`);
[0.75, 0.9].forEach((load) =>
  [10, 12, 16, 24, 64].forEach((threads) =>
    console.log(
      `   ${load.toFixed(2)} ${String(threads).padStart(7)} ${rowFor(threads, load).replace("|", "|       ")}`,
    ),
  ),
);

console.log(`\n2. 10 threads as the load rises.\n\n${HEADING}`);
[0.7, 0.8, 0.84, 0.87, 0.9].forEach((load) =>
  console.log(
    `   ${load.toFixed(2)} ${String(10).padStart(7)} ${rowFor(10, load).replace("|", "|       ")}`,
  ),
);

/**
 * The throughput of a closed network of `threads` requests, in requests per second. Each one
 * waits for one of `servers` servers, does its own work, and then waits for its call, which no
 * other request slows. Buzen's convolution, on the two stations.
 */
const closedNetworkRps = (threads: number, servers: number): number => {
  const ownWorkSeconds = MEAN_SERVICE_MS / 1000;
  const callSeconds = meanCallMs / 1000;
  const factorial = (count: number): number =>
    Array.from({ length: count }, (_, index) => index + 1).reduce(
      (product, value) => product * value,
      1,
    );
  const atServers = (count: number): number =>
    Array.from({ length: count }, (_, index) => Math.min(index + 1, servers)).reduce(
      (weight, serving) => (weight * ownWorkSeconds) / serving,
      1,
    );
  const normaliser = (population: number): number =>
    Array.from({ length: population + 1 }, (_, count) => count).reduce(
      (sum, count) =>
        sum +
        (atServers(count) * callSeconds ** (population - count)) / factorial(population - count),
      0,
    );
  return normaliser(threads - 1) / normaliser(threads);
};

console.log("\n3. The most that each pool can serve.\n");
console.log("   threads   threads ÷ hold   closed network   share of the rate");
[10, 12, 16, 24, 64].forEach((threads) => {
  const byHold = Math.min((threads * 1000) / (MEAN_SERVICE_MS + meanCallMs), replicaCapacityRps);
  const exact = closedNetworkRps(threads, SERVERS);
  console.log(
    `   ${String(threads).padStart(7)}   ${byHold.toFixed(1).padStart(14)}   ${exact.toFixed(1).padStart(14)}   ${(exact / replicaCapacityRps).toFixed(3).padStart(17)}`,
  );
});
