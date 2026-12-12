// One node at each count of threads, with a queue and with none. Items 24 and 25 of
// `docs/reference/MODEL.md` §8, between the two ends that `narrow-pool.ts` reads. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/thread-sweep.ts
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/thread-sweep.ts board
//
// An App Server with 4 servers and a mean service time of 30 ms. With a queue, the node is one
// queue for 4 servers at each count of threads, so the event simulation gives one answer for all
// of them. With no queue, the threads above the servers are the only room, and the node refuses.
// `board` prints the answer of the board only, which is the part that a change to the solver moves.
//
// Each figure of the event simulation is the mean of five seeds of 900 seconds. One seed of 120
// seconds gives a p99 at 0.9 of the rate that is 20% from this mean.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { NO_QUEUE_COMPONENT_ID } from "../../../../tests/event-simulation/regimes";
import { simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const MEAN_SERVICE_MS = 30;
const SERVICE_CV = 0.6;
const SERVERS = 4;
const sigma = Math.sqrt(Math.log(1 + SERVICE_CV ** 2));
const serviceTimeP50Ms = MEAN_SERVICE_MS / Math.exp(sigma ** 2 / 2);
const serviceTimeP99Ms = serviceTimeP50Ms * Math.exp(2.3263478740408408 * sigma);
const replicaCapacityRps = (SERVERS * 1000) / MEAN_SERVICE_MS;
const SEEDS = [11, 23, 37, 41, 59];
const isBoardOnly = process.argv[2] === "board";

const padded = (value: number, width = 5): string => value.toFixed(0).padStart(width);
const percent = (share: number): string => `${(share * 100).toFixed(1).padStart(5)}%`;
const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const rowFor = (component: string, threads: number, load: number): string => {
  const regime: Regime = {
    name: `${component}-${String(threads)}-${String(load)}`,
    subject: "limits",
    about: "One node at one count of threads.",
    services: [
      {
        id: "a",
        component,
        replicas: 1,
        params: { serviceTimeP50Ms, serviceTimeP99Ms, replicaCapacityRps, concurrency: threads },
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
  const boardText = `${percent(1 - board.throughputRps / board.offeredRps)} ${padded(board.latencyP50Ms)} ${padded(board.latencyP99Ms)} ${board.status.padEnd(9)}`;
  if (isBoardOnly) return boardText;

  const runs = SEEDS.map((seed) => {
    const measured = simulate(regime, seed).get("a");
    if (!measured) throw new Error("no answer for a");
    return measured;
  });
  const refused = meanOf(runs.map((measured) => 1 - measured.answeredRps / measured.offeredRps));
  const p99s = runs.map((measured) => measured.p99Ms);
  return `${boardText} | ${percent(refused)} ${padded(meanOf(runs.map((measured) => measured.p50Ms)))} ${padded(meanOf(p99s))}   ${padded(Math.min(...p99s), 3)} to ${padded(Math.max(...p99s), 3)}`;
};

console.log(
  `Service time ${serviceTimeP50Ms.toFixed(1)} / ${serviceTimeP99Ms.toFixed(1)} ms, ${String(SERVERS)} servers, rate ${replicaCapacityRps.toFixed(1)} rps.`,
);

[
  ["app-server", "the default queue of 512"],
  [NO_QUEUE_COMPONENT_ID, "no queue"],
].forEach(([component, queue]) => {
  [0.75, 0.9].forEach((load) => {
    console.log(`\n${String(queue)}, ${String(load)} of the rate`);
    console.log(
      "  threads | board refused   p50   p99 status    | event simulation refused   p50   p99   p99 of the seeds",
    );
    [4, 5, 6, 8, 12, 36].forEach((threads) =>
      console.log(
        `  ${String(threads).padStart(7)} |        ${rowFor(String(component), threads, load)}`,
      ),
    );
  });
});
