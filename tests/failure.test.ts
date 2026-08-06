import { describe, expect, it } from "vitest";

import {
  attemptMultiplier,
  combineFailures,
  fanoutAmplifiedFailure,
  residualFailure,
} from "@/simulation/solver/failure";

/**
 * The whole of Phase 2's retry arithmetic, pinned before anything consumes it.
 *
 * These three functions are where a retry storm either is or is not a real
 * number. Wrong here, and the graph still draws something plausible. The
 * timeout model's own calibration — 1% at the p99, smooth everywhere,
 * monotone in the threshold — is pinned in `quantiles.test.ts`, where the
 * model now lives.
 */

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

describe("fanoutAmplifiedFailure", () => {
  it("is the identity at fanout 1", () => {
    expect(fanoutAmplifiedFailure(0.3, 1)).toBeCloseTo(0.3, 10);
  });

  it("matches 1 - (1 - residual)^fanout exactly", () => {
    // 1 - 0.9^3 = 1 - 0.729 = 0.271
    expect(fanoutAmplifiedFailure(0.1, 3)).toBeCloseTo(0.271, 10);
  });

  it("grows with fanout for the same residual", () => {
    const two = fanoutAmplifiedFailure(0.1, 2);
    const three = fanoutAmplifiedFailure(0.1, 3);
    expect(three).toBeGreaterThan(two);
  });

  it("stays at 0 when there is nothing to fail", () => {
    expect(fanoutAmplifiedFailure(0, 5)).toBe(0);
  });

  it("stays at 1 when the residual is certain", () => {
    expect(fanoutAmplifiedFailure(1, 5)).toBe(1);
  });
});
