import { describe, expect, it } from "vitest";

import {
  attemptMultiplier,
  combineFailures,
  meanFromP99,
  residualFailure,
  timeoutRate,
} from "@/engine/solver/failure";

/**
 * The whole of Phase 2's arithmetic, pinned before anything consumes it.
 *
 * These four functions are where a retry storm either is or is not a real
 * number. Wrong here, and the graph still draws something plausible.
 */

describe("mean from p99", () => {
  /**
   * The property, rather than the arithmetic: a timeout set exactly at the
   * callee's p99 must fire one percent of the time. That is what a p99 means,
   * and it is the whole reason the conversion exists — feeding a p99 straight
   * in as if it were a mean reports 37% instead, which would make every
   * sensibly-configured timeout look like a catastrophe.
   */
  it("is calibrated so a timeout at the p99 fires one percent of the time", () => {
    expect(timeoutRate(meanFromP99(450), 450)).toBeCloseTo(0.01, 9);
    expect(timeoutRate(meanFromP99(18), 18)).toBeCloseTo(0.01, 9);
  });

  it("is zero for a component that declares no service time", () => {
    expect(meanFromP99(0)).toBe(0);
  });
});

describe("timeout rate", () => {
  /**
   * The three figures the exponential model was chosen on. A timeout set well
   * clear of the mean barely fires; one set near it fires constantly.
   */
  it("rises smoothly as latency approaches the timeout", () => {
    expect(timeoutRate(100, 500)).toBeCloseTo(0.0067, 4);
    expect(timeoutRate(400, 500)).toBeCloseTo(0.2865, 4);
    expect(timeoutRate(900, 500)).toBeCloseTo(0.5738, 4);
  });

  it("has no cliff anywhere, including where a step model would have one", () => {
    // The reason this is not a step function on p99. Swept right across the
    // threshold, no single step moves the rate much — where a step model puts
    // its entire output into one gap, and one rps either side of it flips the
    // whole system between healthy and cascading.
    const swept = Array.from({ length: 41 }, (_, index) => timeoutRate(400 + index * 5, 500));
    const jumps = swept.slice(1).map((rate, index) => Math.abs(rate - (swept[index] ?? 0)));

    expect(Math.max(...jumps)).toBeLessThan(0.006);
  });

  it("rises with latency, never falls", () => {
    const swept = [50, 100, 200, 400, 800, 1600].map((latency) => timeoutRate(latency, 500));

    swept.forEach((rate, index) => {
      if (index === 0) return;
      expect(rate).toBeGreaterThan(swept[index - 1] ?? 0);
    });
  });

  it("is zero when the caller declares no timeout, rather than an error", () => {
    // Waiting forever is a real configuration, not a missing value.
    expect(timeoutRate(900, undefined)).toBe(0);
  });

  it("is zero for a node that is not doing anything", () => {
    expect(timeoutRate(0, 500)).toBe(0);
  });

  it("never reaches 1 — a timeout does not stop the fast calls succeeding", () => {
    expect(timeoutRate(1_000_000, 1)).toBeLessThan(1);
  });
});

describe("combining failures", () => {
  it("returns the single rate when there is only one", () => {
    expect(combineFailures(0.25)).toBeCloseTo(0.25, 9);
  });

  it("combines as at-least-one, not as a sum", () => {
    // 0.5 and 0.5 is 0.75, not 1.0. A sum would make two coin flips a
    // certainty, which is how error rates end up above 100%.
    expect(combineFailures(0.5, 0.5)).toBeCloseTo(0.75, 9);
  });

  it("is certain once any component is certain", () => {
    expect(combineFailures(1, 0.3)).toBeCloseTo(1, 9);
  });

  it("is nothing when nothing fails", () => {
    expect(combineFailures(0, 0, 0)).toBeCloseTo(0, 9);
  });
});

describe("attempt multiplier", () => {
  it("is exactly 1 when the policy allows no retry", () => {
    // The identity the whole restructure rests on: an edge with no retry must
    // leave every existing number untouched.
    expect(attemptMultiplier(0.9, 1)).toBe(1);
    expect(attemptMultiplier(0.9, 0)).toBe(1);
  });

  it("is exactly 1 when nothing is failing, however generous the budget", () => {
    expect(attemptMultiplier(0, 5)).toBe(1);
  });

  it("follows the geometric series", () => {
    // Three attempts at a 50% failure rate: 1 + 0.5 + 0.25.
    expect(attemptMultiplier(0.5, 3)).toBeCloseTo(1.75, 9);
    expect(attemptMultiplier(0.1, 2)).toBeCloseTo(1.1, 9);
  });

  /**
   * The property that decides what a retry storm actually is. Retries on one
   * edge cannot run away — they saturate at the budget. Amplification without
   * limit needs a cycle, where each pass multiplies again.
   */
  it("is bounded by the attempt budget, however bad it gets", () => {
    expect(attemptMultiplier(0.999, 3)).toBeLessThanOrEqual(3);
    expect(attemptMultiplier(1, 3)).toBe(3);
  });

  it("stays finite as the failure rate approaches certainty", () => {
    // The closed form divides by (1 − p), which blows up long before p is
    // exactly 1. Every one of these must be a real number.
    [0.9, 0.99, 0.999, 0.999999, 1 - 1e-12, 1].forEach((probability) => {
      const multiplier = attemptMultiplier(probability, 4);

      expect(Number.isFinite(multiplier)).toBe(true);
      expect(multiplier).toBeGreaterThan(0);
      expect(multiplier).toBeLessThanOrEqual(4);
    });
  });

  it("rises with the failure rate, never falls", () => {
    const rates = [0, 0.2, 0.4, 0.6, 0.8, 0.95, 1];
    const multipliers = rates.map((rate) => attemptMultiplier(rate, 3));

    multipliers.forEach((multiplier, index) => {
      if (index === 0) return;
      expect(multiplier).toBeGreaterThanOrEqual(multipliers[index - 1] ?? 0);
    });
  });
});

describe("residual failure", () => {
  it("is the raw failure rate when there is no retry", () => {
    expect(residualFailure(0.3, 1)).toBeCloseTo(0.3, 9);
  });

  it("compounds across attempts", () => {
    // Three independent tries at a 50% failure rate leave one in eight failing.
    expect(residualFailure(0.5, 3)).toBeCloseTo(0.125, 9);
  });

  it("stays certain when the callee is completely down", () => {
    // Retrying something that is not there does not help, and this is what
    // carries that fact upstream into the caller's own error rate.
    expect(residualFailure(1, 5)).toBeCloseTo(1, 9);
  });

  it("is nothing when nothing fails", () => {
    expect(residualFailure(0, 3)).toBe(0);
  });

  it("only ever falls as the budget grows", () => {
    expect(residualFailure(0.4, 1)).toBeGreaterThan(residualFailure(0.4, 2));
    expect(residualFailure(0.4, 2)).toBeGreaterThan(residualFailure(0.4, 3));
  });
});
