import { describe, expect, it } from "vitest";

import { checkOperationalLaws } from "./simulate";

import type { OperationalCounts } from "./simulate";

const consistent: OperationalCounts = {
  arrivals: 1000,
  results: 990,
  openAtEnd: 10,
  mostHeld: 640,
  populationAreaMs: 52_000,
  requestTimeMs: 52_000,
};

describe("the operational laws that each run of the event simulation checks", () => {
  it("accept counts that keep all three", () => {
    expect(() => checkOperationalLaws("a", consistent)).not.toThrow();
  });

  it("refuse a request with two results", () => {
    expect(() => checkOperationalLaws("a", { ...consistent, results: 991 })).toThrow(
      /1000 requests arrived and 991 have a result, but 10 are open/,
    );
  });

  it("refuse more open requests than the service holds", () => {
    expect(() =>
      checkOperationalLaws("a", { ...consistent, arrivals: 1700, openAtEnd: 710 }),
    ).toThrow(/710 requests are open at the end, and the service holds 640/);
  });

  it("refuse latencies that are not the time in the service", () => {
    expect(() => checkOperationalLaws("a", { ...consistent, requestTimeMs: 51_000 })).toThrow(
      /Little's law fails/,
    );
  });
});
