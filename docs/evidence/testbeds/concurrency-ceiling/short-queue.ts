// A node with few places above its servers refuses requests below its rate. Item 25 of
// `docs/reference/MODEL.md` §8. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/short-queue.ts
//
// One service with 4 or 16 servers at a mean service time of 30 ms, no queue, and some threads
// above the servers. A request that finds each thread busy is refused. The formula is the loss of
// an M/M/c/K queue: `servers` at work, and `places` more that wait. It is exact with no place
// above the servers, where the loss does not change with the spread of the service time.
//
// Each figure of the event simulation is the mean of five seeds of 600 seconds. It takes about
// 2 minutes.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { NO_QUEUE_COMPONENT_ID } from "../../../../tests/event-simulation/regimes";
import { simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const MEAN_SERVICE_MS = 30;
const SERVICE_CV = 0.6;
const sigma = Math.sqrt(Math.log(1 + SERVICE_CV ** 2));
const serviceTimeP50Ms = MEAN_SERVICE_MS / Math.exp(sigma ** 2 / 2);
const serviceTimeP99Ms = serviceTimeP50Ms * Math.exp(2.3263478740408408 * sigma);
const SEEDS = [11, 23, 37, 41, 59];
const PLACES = [0, 1, 2, 4, 8, 16, 32];

const percent = (share: number): string => `${(share * 100).toFixed(1).padStart(5)}%`;
const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** The share that an M/M/c/K queue refuses. */
const finiteRoomLoss = (servers: number, places: number, load: number): number => {
  const offered = load * servers;
  const weights = [1];
  for (let count = 1; count <= servers + places; count += 1) {
    weights.push(((weights[count - 1] ?? 0) * offered) / Math.min(count, servers));
  }
  return (weights[weights.length - 1] ?? 0) / weights.reduce((sum, weight) => sum + weight, 0);
};

[4, 16].forEach((servers) => {
  const replicaCapacityRps = (servers * 1000) / MEAN_SERVICE_MS;
  [0.75, 0.9, 0.95].forEach((load) => {
    console.log(`\n${String(servers)} servers at ${String(load)} of the rate. Refused share.`);
    console.log("  places above the servers | formula | event simulation | board");
    PLACES.forEach((places) => {
      const regime: Regime = {
        name: `short-queue-${String(servers)}-${String(places)}-${String(load)}`,
        subject: "limits",
        about: "Few places above the servers, and no queue.",
        services: [
          {
            id: "a",
            component: NO_QUEUE_COMPONENT_ID,
            replicas: 1,
            params: {
              serviceTimeP50Ms,
              serviceTimeP99Ms,
              replicaCapacityRps,
              concurrency: servers + places,
              errorRate: 0,
            },
            calls: [],
            callOrder: "sequence",
          },
        ],
        rps: replicaCapacityRps * load,
        seconds: 700,
        warmUpSeconds: 100,
      };
      const board = solveOnBoard(regime, "fanout").a;
      if (!board) throw new Error("no answer for a");
      const refused = meanOf(
        SEEDS.map((seed) => {
          const measured = simulate(regime, seed).get("a");
          if (!measured) throw new Error("no answer for a");
          return 1 - measured.answeredRps / measured.offeredRps;
        }),
      );
      console.log(
        `  ${String(places).padStart(24)} |  ${percent(finiteRoomLoss(servers, places, load))} |           ${percent(refused)} | ${percent(1 - board.throughputRps / board.offeredRps)}`,
      );
    });
  });
});
