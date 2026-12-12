import { describe, expect, it } from "vitest";

import { exactSojournQuantileMs } from "./erlang-c";
import { EVENT_SIMULATION_SEED, serviceShape, simulate } from "./simulate";

import type { Regime, ServiceSpec } from "./regimes";

/**
 * The event simulation against exact M/M/c, on one node with exponential service and no thread
 * pool. `MODEL.md` §9.5. Each tolerance is the largest error over five seeds, with a margin.
 *
 * The exact answer is at the event simulation's own mean and load. It draws exponential times
 * with the mean of the log-normal through the stated pair, which is not the mean of the pair
 * read as exponential, and it counts its servers at that mean.
 */
const P50_TOLERANCE_PERCENT = 6;
const P99_TOLERANCE_PERCENT = 8;
const MEAN_SERVICE_MS = 10;

const oneNode = (servers: number, load: number): Regime => {
  const replicaCapacityRps = (servers * 1000) / MEAN_SERVICE_MS;
  return {
    name: `erlang-c-${String(servers)}-${String(load)}`,
    subject: "control",
    about: "One node with exponential service and no thread pool.",
    services: [
      {
        id: "a",
        component: "app-server",
        replicas: 1,
        params: {
          serviceTimeP50Ms: MEAN_SERVICE_MS * Math.LN2,
          serviceTimeP99Ms: MEAN_SERVICE_MS * Math.log(100),
          replicaCapacityRps,
          concurrency: 1_000_000,
        },
        calls: [],
        callOrder: "sequence",
      },
    ],
    rps: replicaCapacityRps * load,
    serviceTimes: "exponential",
    seconds: 130,
    warmUpSeconds: 30,
  };
};

const errorPercent = (measured: number, exact: number): number => (measured / exact - 1) * 100;

describe("the event simulation against exact M/M/c (MODEL.md §9.5)", () => {
  it.each([16, 64])(
    "agrees on the quantiles of a node stated at %s servers, at 0.9 of its rate",
    (servers) => {
      const regime = oneNode(servers, 0.9);
      const [service] = regime.services as [ServiceSpec];
      const shape = serviceShape(service);
      const load = (regime.rps * shape.meanMs) / (1000 * shape.servers);
      const measured = simulate(regime, EVENT_SIMULATION_SEED).get("a");

      expect(
        Math.abs(
          errorPercent(
            measured?.p50Ms ?? 0,
            exactSojournQuantileMs(shape.servers, load, 0.5, shape.meanMs),
          ),
        ),
      ).toBeLessThanOrEqual(P50_TOLERANCE_PERCENT);
      expect(
        Math.abs(
          errorPercent(
            measured?.p99Ms ?? 0,
            exactSojournQuantileMs(shape.servers, load, 0.99, shape.meanMs),
          ),
        ),
      ).toBeLessThanOrEqual(P99_TOLERANCE_PERCENT);
    },
  );
});
