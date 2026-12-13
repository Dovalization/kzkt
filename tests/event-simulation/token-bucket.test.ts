import { describe, expect, it } from "vitest";

import { EVENT_SIMULATION_SEED, simulate } from "./simulate";

import type { Measured } from "./simulate";

const LIMIT_RPS = 100;

const measureEntry = (rps: number, rateLimitRps?: number): Measured => {
  const entry = simulate(
    {
      name: "token-bucket",
      subject: "limits",
      about: "One App Server behind a token bucket.",
      services: [
        {
          id: "api",
          component: "app-server",
          replicas: 1,
          calls: [],
          callOrder: "sequence",
          ...(rateLimitRps === undefined ? {} : { rateLimitRps }),
        },
      ],
      rps,
      seconds: 330,
      warmUpSeconds: 30,
    },
    EVENT_SIMULATION_SEED,
  ).get("api");
  if (!entry) throw new Error("no figures for api");
  return entry;
};

describe("a token bucket in the event simulation", () => {
  const overLimit = measureEntry(123, LIMIT_RPS);

  it("answers at its rate and refuses the rest", () => {
    expect(Math.abs(overLimit.answeredRps / LIMIT_RPS - 1)).toBeLessThan(0.02);
    expect(Math.abs(overLimit.errorRate - (1 - LIMIT_RPS / 123))).toBeLessThan(0.01);
  });

  it("adds no wait to the requests that it admits", () => {
    const noLimit = measureEntry(LIMIT_RPS);
    expect(Math.abs(overLimit.p50Ms / noLimit.p50Ms - 1)).toBeLessThan(0.03);
    expect(Math.abs(overLimit.p99Ms / noLimit.p99Ms - 1)).toBeLessThan(0.1);
  });

  it("refuses almost nothing at half of its rate, because it holds one second of tokens", () => {
    const halfLimit = measureEntry(LIMIT_RPS / 2, LIMIT_RPS);
    const noLimit = measureEntry(LIMIT_RPS / 2);
    expect(halfLimit.errorRate - noLimit.errorRate).toBeLessThan(0.001);
  });
});
