import { describe, expect, it } from "vitest";

import {
  exceedance,
  interpolateP95,
  maxOfN,
  meanFrom,
  normalCdf,
  normalQuantile,
} from "@/simulation/solver/quantiles";

/**
 * The one fitted distribution, pinned at the properties the model rests on.
 *
 * Every claim here is a calibration rather than an implementation detail: the
 * pair passes through its own quantiles, the tails agree with the exponential
 * fallback at the one point the registry states, and N = 1 is the identity
 * everywhere. Wrong in any of these and the walk's numbers drift without a
 * graph ever looking implausible.
 */

describe("normal CDF and quantile", () => {
  it("round-trips through each other", () => {
    [0.01, 0.05, 0.5, 0.95, 0.99].forEach((p) => {
      expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 6);
    });
  });

  it("agrees with the tabulated z-scores", () => {
    expect(normalQuantile(0.5)).toBeCloseTo(0, 9);
    expect(normalQuantile(0.95)).toBeCloseTo(1.6449, 4);
    expect(normalQuantile(0.99)).toBeCloseTo(2.3263, 4);
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
  });
});

describe("interpolated p95", () => {
  it("lands strictly between the pair, closer to the p99 in log space", () => {
    const p95 = interpolateP95(12, 45);

    expect(p95).toBeGreaterThan(12);
    expect(p95).toBeLessThan(45);
    // z₉₅/z₉₉ ≈ 0.707: the p95 sits ~71% of the way up in log space.
    expect(Math.log(p95 / 12) / Math.log(45 / 12)).toBeCloseTo(0.7071, 3);
  });

  it("collapses to the p99 for a degenerate pair", () => {
    expect(interpolateP95(0, 45)).toBe(45);
    expect(interpolateP95(45, 45)).toBe(45);
  });
});

describe("mean of a pair", () => {
  it("sits above the median and below the p99 for every registry pair", () => {
    [
      [12, 45],
      [3, 18],
      [1, 4],
    ].forEach(([p50 = 0, p99 = 0]) => {
      const mean = meanFrom(p50, p99);
      expect(mean).toBeGreaterThan(p50);
      expect(mean).toBeLessThan(p99);
    });
  });

  it("is the exponential's mean when only the tail is stated", () => {
    expect(meanFrom(0, 460.5)).toBeCloseTo(100, 1);
  });

  it("is the value itself for a point mass", () => {
    expect(meanFrom(45, 45)).toBe(45);
    expect(meanFrom(0, 0)).toBe(0);
  });
});

describe("exceedance", () => {
  it("is exactly 1% at the pair's own p99 — the calibration both models share", () => {
    expect(exceedance(3, 18, 18)).toBeCloseTo(0.01, 6);
    expect(exceedance(0, 18, 18)).toBeCloseTo(0.01, 6);
  });

  it("is exactly 50% at the pair's own p50", () => {
    expect(exceedance(3, 18, 3)).toBeCloseTo(0.5, 6);
  });

  it("respects the declared tail: a wider pair times out more beyond the p99", () => {
    // Same p99, different width. Past the p99 the wide pair (heavier tail)
    // must keep failing more than the tight one.
    expect(exceedance(3, 18, 36)).toBeGreaterThan(exceedance(9, 18, 36));
  });

  it("has no cliff for a zero-width pair — it routes to the smooth fallback", () => {
    const swept = Array.from({ length: 41 }, (_, index) => exceedance(18, 18, 10 + index * 0.4));
    const jumps = swept.slice(1).map((rate, index) => Math.abs(rate - (swept[index] ?? 0)));

    expect(Math.max(...jumps)).toBeLessThan(0.05);
  });

  it("is monotone in the threshold", () => {
    const swept = [1, 3, 9, 18, 36, 72].map((threshold) => exceedance(3, 18, threshold));

    swept.slice(1).forEach((rate, index) => {
      expect(rate).toBeLessThan(swept[index] ?? 0);
    });
  });
});

describe("max of N", () => {
  it("is the identity at N = 1, on both tracks", () => {
    expect(maxOfN(3, 18, 0.5, 1)).toBe(3);
    expect(maxOfN(3, 18, 0.99, 1)).toBe(18);
  });

  it("widens with N, and more at the tail than at the median in absolute terms", () => {
    const p50Widened = maxOfN(3, 18, 0.5, 3);
    const p99Widened = maxOfN(3, 18, 0.99, 3);

    expect(p50Widened).toBeGreaterThan(3);
    expect(p99Widened).toBeGreaterThan(18);
    expect(p99Widened - 18).toBeGreaterThan(p50Widened - 3);
  });

  it("does not widen a point mass — N identical calls finish together", () => {
    expect(maxOfN(18, 18, 0.99, 4)).toBe(18);
    expect(maxOfN(18, 18, 0.5, 4)).toBe(18);
  });

  it("matches the exponential closed form when only the tail is stated", () => {
    // ln(1 − 0.99^(1/2)) / ln(0.01) ≈ 1.15 — fanout 2 widens an exponential
    // p99 by about 15%.
    expect(maxOfN(0, 100, 0.99, 2)).toBeCloseTo(115, 0);
  });

  it("is monotone in N", () => {
    const swept = [1, 2, 4, 8].map((n) => maxOfN(3, 18, 0.99, n));

    swept.slice(1).forEach((widened, index) => {
      expect(widened).toBeGreaterThan(swept[index] ?? Infinity);
    });
  });
});
