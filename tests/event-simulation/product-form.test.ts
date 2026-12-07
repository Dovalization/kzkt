import { describe, expect, it } from "vitest";

import { exactRatesAtSharedStore } from "./product-form";
import { sharedStoreRegime } from "./regimes";
import { EVENT_SIMULATION_SEED, serviceShape, simulate } from "./simulate";

import type { ClosedCaller } from "./product-form";
import type { Regime, ServiceSpec } from "./regimes";

/** Five seeds put the event simulation within 0.2% of the exact rate; this is that, with room for rounding. */
const AGREEMENT_PERCENT = 0.5;
const OFFERED_RPS = 3000;
/** Each case runs 330 simulated seconds, which takes a few seconds in a full suite. */
const CASE_TIMEOUT_MS = 30_000;

const closedCallerOf = (service: ServiceSpec): ClosedCaller => {
  const shape = serviceShape(service);
  return {
    threads: service.params?.["concurrency"] ?? 0,
    servers: shape.servers,
    meanMs: shape.meanMs,
    // A request whose own work fails makes no call.
    callsPerRequest: 1 - shape.baseErrorRate,
  };
};

const exactRegimeOf = (threads: [number, number]): Regime => ({
  ...sharedStoreRegime(
    `exact ${threads.join(" and ")}`,
    "Both pools full, and exponential service times.",
    [OFFERED_RPS, OFFERED_RPS],
    threads,
  ),
  serviceTimes: "exponential",
});

describe("the event simulation against the exact answer, for two full pools that share one store", () => {
  (
    [
      [128, 128],
      [512, 128],
      [32, 128],
    ] as const
  ).forEach((threads) => {
    it(
      `gives each caller its exact rate, with ${threads.join(" and ")} threads`,
      () => {
        const regime = exactRegimeOf([...threads]);
        const [first, second, store] = regime.services;
        if (!first || !second || !store)
          throw new Error("a shared-store regime has three services");
        const storeShape = serviceShape(store);
        const exactRates = exactRatesAtSharedStore(
          [closedCallerOf(first), closedCallerOf(second)],
          {
            servers: storeShape.servers,
            meanMs: storeShape.meanMs,
          },
        );
        const measured = simulate(regime, EVENT_SIMULATION_SEED);

        [first, second].forEach((caller, index) => {
          const answeredRps =
            (exactRates[index] ?? 0) *
            (1 - serviceShape(caller).baseErrorRate) *
            (1 - storeShape.baseErrorRate);
          const measuredRps = measured.get(caller.id)?.answeredRps ?? 0;
          expect(Math.abs((measuredRps / answeredRps - 1) * 100)).toBeLessThan(AGREEMENT_PERCENT);
        });
      },
      CASE_TIMEOUT_MS,
    );
  });
});
