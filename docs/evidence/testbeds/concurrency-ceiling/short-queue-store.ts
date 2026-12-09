// A caller in front of a store with little room, from below the rate of the store to twice it.
// Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/short-queue-store.ts board
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/short-queue-store.ts simulate
//
// `board` prints the board at six shares of the rate of the store. `simulate` adds the event
// simulation, as the mean of five seeds of 900 seconds.
//
// `a` is an App Server with 128 threads and a queue of 512. `b` has 4 servers at a mean of
// 30 ms, so it serves 133.3 rps, and it has no queue. Its threads are its servers and the places
// where a request waits for one. The probe runs with 4 places and with 32.
//
// The room of `b` is less than the threads of `a`. So `b` fills first: it refuses the requests
// that find no thread, and `a` has threads to spare.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { NO_QUEUE_COMPONENT_ID } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const STORE_SERVERS = 4;
const STORE_RATE_RPS = 400 / 3;
const STORE_P50_MS = 25.7;
const STORE_P99_MS = 93.5;
const WAITING_PLACES = [4, 32];
const SHARES_OF_THE_STORE_RATE = [0.75, 0.9, 1, 1.2, 1.5, 2];
const SEEDS = Array.from({ length: 5 }, (_, index) => EVENT_SIMULATION_SEED + index);
const SECONDS = 900;
const WARM_UP_SECONDS = 100;

const [mode = "board"] = process.argv.slice(2);
if (mode !== "board" && mode !== "simulate") throw new Error(`no mode ${mode}`);

const regimeAt = (waitingPlaces: number, shareOfTheStoreRate: number): Regime => ({
  name: `short-queue-store-${String(waitingPlaces)}`,
  subject: "limits",
  about: "An App Server calls a store with 4 servers and little room.",
  services: [
    {
      id: "a",
      component: "compute.app_server",
      replicas: 1,
      params: { errorRate: 0 },
      calls: [{ target: "b", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "b",
      component: NO_QUEUE_COMPONENT_ID,
      replicas: 1,
      params: {
        errorRate: 0,
        rpsPerReplica: STORE_RATE_RPS,
        serviceTimeP50Ms: STORE_P50_MS,
        serviceTimeP99Ms: STORE_P99_MS,
        concurrency: STORE_SERVERS + waitingPlaces,
      },
      calls: [],
      callOrder: "sequence",
    },
  ],
  rps: STORE_RATE_RPS * shareOfTheStoreRate,
  seconds: SECONDS,
  warmUpSeconds: WARM_UP_SECONDS,
});

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const figures = (errorRate: number, p50Ms: number, p99Ms: number): string =>
  `errors ${(errorRate * 100).toFixed(1).padStart(5)}%  p50 ${p50Ms.toFixed(0).padStart(5)}  p99 ${p99Ms.toFixed(0).padStart(5)}`;

WAITING_PLACES.forEach((waitingPlaces) => {
  console.log(
    `\n${String(STORE_SERVERS)} servers and ${String(waitingPlaces)} places to wait, at the entry \`a\``,
  );
  SHARES_OF_THE_STORE_RATE.forEach((shareOfTheStoreRate) => {
    const regime = regimeAt(waitingPlaces, shareOfTheStoreRate);
    const nodes = solveOnBoard(regime, "fanout");
    const { a: entry, b: store } = nodes;
    if (!entry || !store) throw new Error("the board has no a or no b");
    const boardLine = `${String(Math.round(shareOfTheStoreRate * 100)).padStart(4)}%  board ${figures(entry.errorRate, entry.latencyP50Ms, entry.latencyMs)}  a ${entry.status.padEnd(9)} b ${store.status.padEnd(9)}`;
    if (mode === "board") {
      console.log(boardLine);
      return;
    }
    const measured = SEEDS.map((seed) => {
      const entryMeasured = simulate(regime, seed).get("a");
      if (!entryMeasured) throw new Error("the event simulation has no a");

      return entryMeasured;
    });
    const p99s = measured.map((run) => run.p99Ms);
    console.log(
      `${boardLine} | event simulation ${figures(
        mean(measured.map((run) => run.errorRate)),
        mean(measured.map((run) => run.p50Ms)),
        mean(p99s),
      )}  p99 of the seeds ${Math.min(...p99s).toFixed(0)} to ${Math.max(...p99s).toFixed(0)}`,
    );
  });
});
