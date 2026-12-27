import {
  attenuateResidual,
  combineErrorRates,
  getAmplification,
  getEdgeBaseRps,
  getEdgeTimeoutRate,
  getEdgeWaitMs,
  getFanoutErrorRate,
  getResidualErrorRate,
  isAwaited,
} from "kzkt/simulation/solver/edge";
import {
  exceedance,
  interpolateP95,
  maxOfN,
  normalCdf,
  normalQuantile,
  toMean,
} from "kzkt/simulation/solver/lognormal";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";

/**
 * Direct tests of one edge's arithmetic, isolated from the load/failure
 * coupling and the recursive walk a full `solve()` design would introduce.
 *
 * The retry arithmetic (`combineErrorRates`/`attemptMultiplier`/`getResidualErrorRate`/
 * `getFanoutErrorRate`) is where a retry storm either is or is not a real
 * number — wrong here, and the graph still draws something plausible. The
 * fitted latency distribution (`normalCdf`/`normalQuantile`/`interpolateP95`/
 * `toMean`/`exceedance`/`maxOfN`) is fixed at the properties the model
 * rests on: the pair passes through its own quantiles, the tails agree with
 * the exponential fallback at the one point the registry states, and N = 1
 * is the identity everywhere.
 */

const edge = (patch: Partial<Edge> = {}): Edge => ({
  id: "e",
  from: { nodeId: "a" },
  to: { nodeId: "b" },
  mode: "sync",
  fanout: 1,
  ...patch,
});

describe("combining failures", () => {
  it("returns the single rate when there is only one", () => {
    expect(combineErrorRates(0.25)).toBeCloseTo(0.25, 9);
  });

  it("combines as at-least-one, not as a sum", () => {
    // 0.5 and 0.5 is 0.75, not 1.0. A sum would make two coin flips a
    // certainty, which is how error rates end up above 100%.
    expect(combineErrorRates(0.5, 0.5)).toBeCloseTo(0.75, 9);
  });

  it("is certain once any component is certain", () => {
    expect(combineErrorRates(1, 0.3)).toBeCloseTo(1, 9);
  });

  it("is nothing when nothing fails", () => {
    expect(combineErrorRates(0, 0, 0)).toBeCloseTo(0, 9);
  });
});

describe("attempt multiplier", () => {
  it("is exactly 1 when the policy allows no retry", () => {
    // The identity the whole restructure rests on: an edge with no retry must
    // leave every existing number untouched.
    expect(getAmplification(0.9, 1)).toBe(1);
    expect(getAmplification(0.9, 0)).toBe(1);
  });

  it("is exactly 1 when nothing is failing, however generous the budget", () => {
    expect(getAmplification(0, 5)).toBe(1);
  });

  it("follows the geometric series", () => {
    // Three attempts at a 50% failure rate: 1 + 0.5 + 0.25.
    expect(getAmplification(0.5, 3)).toBeCloseTo(1.75, 9);
    expect(getAmplification(0.1, 2)).toBeCloseTo(1.1, 9);
  });

  /**
   * The property that decides what a retry storm actually is. Retries on one
   * edge cannot run away — they saturate at the budget. Amplification without
   * limit needs a cycle, where each pass multiplies again.
   */
  it("is bounded by the attempt budget, however bad it gets", () => {
    expect(getAmplification(0.999, 3)).toBeLessThanOrEqual(3);
    expect(getAmplification(1, 3)).toBe(3);
  });

  it("stays finite as the failure rate approaches certainty", () => {
    // The closed form divides by (1 − p), which blows up long before p is
    // exactly 1. Every one of these must be a real number.
    [0.9, 0.99, 0.999, 0.999999, 1 - 1e-12, 1].forEach((probability) => {
      const multiplier = getAmplification(probability, 4);

      expect(Number.isFinite(multiplier)).toBe(true);
      expect(multiplier).toBeGreaterThan(0);
      expect(multiplier).toBeLessThanOrEqual(4);
    });
  });

  it("rises with the failure rate, never falls", () => {
    const rates = [0, 0.2, 0.4, 0.6, 0.8, 0.95, 1];
    const multipliers = rates.map((rate) => getAmplification(rate, 3));

    multipliers.forEach((multiplier, index) => {
      if (index === 0) return;
      expect(multiplier).toBeGreaterThanOrEqual(multipliers[index - 1] ?? 0);
    });
  });
});

describe("residual failure", () => {
  it("is the raw failure rate when there is no retry", () => {
    expect(getResidualErrorRate(0.3, 1)).toBeCloseTo(0.3, 9);
  });

  it("compounds across attempts", () => {
    // Three independent tries at a 50% failure rate leave one in eight failing.
    expect(getResidualErrorRate(0.5, 3)).toBeCloseTo(0.125, 9);
  });

  it("stays certain when the downstream service is completely down", () => {
    // Retrying something that is not there does not help, and this is what
    // carries that fact upstream into the caller's own error rate.
    expect(getResidualErrorRate(1, 5)).toBeCloseTo(1, 9);
  });

  it("is nothing when nothing fails", () => {
    expect(getResidualErrorRate(0, 3)).toBe(0);
  });

  it("only ever falls as the budget grows", () => {
    expect(getResidualErrorRate(0.4, 1)).toBeGreaterThan(getResidualErrorRate(0.4, 2));
    expect(getResidualErrorRate(0.4, 2)).toBeGreaterThan(getResidualErrorRate(0.4, 3));
  });
});

/**
 * `RetryPolicy.budget` — declared at Phase 0, read by nothing until 2026-08-30,
 * while `retry.storm` told the user it was "the thing that actually
 * bounds it". scope-solver-opportunities.
 *
 * The property that matters most is the last one: a budget must bound
 * RESILIENCE as well as load, or it would buy three attempts' worth of success
 * at one and a half attempts' worth of traffic.
 */
describe("a retry budget", () => {
  /** Float slack for the property checks below — these compare derived values. */
  const EPSILON = 1e-9;

  /** Swept rather than sampled: the properties below hold everywhere or nowhere. */
  const RATES = Array.from({ length: 201 }, (_, step) => step / 200);
  const COARSE_RATES = Array.from({ length: 51 }, (_, step) => step / 50);
  const ATTEMPT_COUNTS = [1, 2, 3, 4, 5, 8, 13, 50];

  it("changes nothing when absent — every existing figure is this arm", () => {
    expect(getAmplification(0.5, 3, undefined)).toBe(getAmplification(0.5, 3));
    expect(getResidualErrorRate(0.5, 3, undefined)).toBe(getResidualErrorRate(0.5, 3));
  });

  it("changes nothing while the failure rate stays under it", () => {
    // At p = 0.1 with two attempts the multiplier is 1.1, so retries are 10% of
    // base and a 25% budget is never reached. A budget does not refuse retries
    // below its own ratio — that is what makes it a budget rather than a cap.
    expect(getAmplification(0.1, 2, 0.25)).toBeCloseTo(1.1, 9);
    expect(getResidualErrorRate(0.1, 2, 0.25)).toBeCloseTo(0.01, 9);
  });

  it("holds the multiplier at exactly 1 + budget once it binds", () => {
    // p = 0.5, three attempts: the unbudgeted multiplier is 1.75, so retries
    // are 75% of base. A 20% budget permits 0.2/0.75 of requests their retries.
    expect(getAmplification(0.5, 3, 0.2)).toBeCloseTo(1.2, 9);
    expect(getAmplification(0.9, 5, 0.1)).toBeCloseTo(1.1, 9);
  });

  it("is a policy that never retries at zero, not a missing value", () => {
    expect(getAmplification(0.5, 3, 0)).toBe(1);
    // And the failure rate is the single-attempt one, because that is what
    // never retrying means.
    expect(getResidualErrorRate(0.5, 3, 0)).toBeCloseTo(0.5, 9);
  });

  it("buys back load by spending availability, which is the whole trade", () => {
    const unbudgeted = getResidualErrorRate(0.5, 3);
    const budgeted = getResidualErrorRate(0.5, 3, 0.2);

    // 0.125 unbudgeted; the budget lifts it, and to less than one attempt's
    // 0.5 because most requests still get their retries.
    expect(unbudgeted).toBeCloseTo(0.125, 9);
    expect(budgeted).toBeGreaterThan(unbudgeted);
    expect(budgeted).toBeLessThan(getResidualErrorRate(0.5, 1));
  });

  it("is bit-identical to no budget at all, across the whole input space", () => {
    // The identity the change rests on, checked as a property rather than at
    // the three points somebody thought of. `Object.is`, not `toBeCloseTo`:
    // `1 + f(m − 1)` has to reproduce `m` exactly at `f = 1`, or every design
    // in the corpus drifts in its last bits for a feature none of them use.
    const drift = RATES.flatMap((probability) =>
      ATTEMPT_COUNTS.flatMap((attempts) => [
        ...(Object.is(
          getAmplification(probability, attempts, undefined),
          getAmplification(probability, attempts),
        )
          ? []
          : [`multiplier at p=${probability} n=${attempts}`]),
        ...(Object.is(
          getResidualErrorRate(probability, attempts, undefined),
          getResidualErrorRate(probability, attempts),
        )
          ? []
          : [`residual at p=${probability} n=${attempts}`]),
      ]),
    );

    expect(drift).toEqual([]);
  });

  it("never escapes its own bounds, at any budget", () => {
    // Three properties that have to hold everywhere, not just where the
    // examples above land: the multiplier stays between one attempt and the
    // unbudgeted series, it never exceeds `1 + budget`, and the residual stays
    // between the fully-retried `p^N` and the un-retried `p`. A budget can only
    // move both numbers toward "did not retry".
    const violationsAt = (probability: number, attempts: number, budget: number): string[] => {
      const multiplier = getAmplification(probability, attempts, budget);
      const residual = getResidualErrorRate(probability, attempts, budget);
      const unbudgetedMultiplier = getAmplification(probability, attempts);
      const unbudgetedResidual = getResidualErrorRate(probability, attempts);
      const at = `p=${probability} n=${attempts} b=${budget}`;

      return [
        ...(multiplier < 1 - EPSILON ? [`multiplier under 1 — ${at}`] : []),
        ...(multiplier > unbudgetedMultiplier + EPSILON
          ? [`multiplier over the unbudgeted series — ${at}`]
          : []),
        ...(multiplier > 1 + budget + EPSILON ? [`multiplier over 1+budget — ${at}`] : []),
        ...(residual < unbudgetedResidual - EPSILON ? [`residual under p^N — ${at}`] : []),
        ...(residual > Math.max(probability, unbudgetedResidual) + EPSILON
          ? [`residual over p — ${at}`]
          : []),
      ];
    };

    const violations = COARSE_RATES.flatMap((probability) =>
      [1, 2, 3, 5, 10].flatMap((attempts) =>
        [0, 0.001, 0.1, 0.5, 1, 3, 100].flatMap((budget) =>
          violationsAt(probability, attempts, budget),
        ),
      ),
    );

    expect(violations).toEqual([]);
  });

  it("weighs the two populations with the SAME fraction on both sides", () => {
    // The load side and the failure side must agree about how many calls were
    // made. Recovering the fraction from the multiplier and applying it by hand
    // to the failure mixture has to reproduce `getResidualErrorRate` exactly — if
    // the two ever read different fractions, a design's throughput and its
    // error rate would be describing different systems.
    const probability = 0.6;
    const attempts = 4;
    const budget = 0.3;

    const permitted =
      (getAmplification(probability, attempts, budget) - 1) /
      (getAmplification(probability, attempts) - 1);
    const byHand = permitted * probability ** attempts + (1 - permitted) * probability;

    expect(getResidualErrorRate(probability, attempts, budget)).toBeCloseTo(byHand, 12);
  });
});

describe("getFanoutErrorRate", () => {
  it("is the identity at fanout 1", () => {
    expect(getFanoutErrorRate(0.3, 1)).toBeCloseTo(0.3, 10);
  });

  it("matches 1 - (1 - residual)^fanout exactly", () => {
    // 1 - 0.9^3 = 1 - 0.729 = 0.271
    expect(getFanoutErrorRate(0.1, 3)).toBeCloseTo(0.271, 10);
  });

  it("grows with fanout for the same residual", () => {
    const two = getFanoutErrorRate(0.1, 2);
    const three = getFanoutErrorRate(0.1, 3);
    expect(three).toBeGreaterThan(two);
  });

  it("stays at 0 when there is nothing to fail", () => {
    expect(getFanoutErrorRate(0, 5)).toBe(0);
  });

  it("stays at 1 when the residual is certain", () => {
    expect(getFanoutErrorRate(1, 5)).toBe(1);
  });
});

describe("attenuateResidual", () => {
  it("leaves the residual untouched when no fallback is declared", () => {
    expect(attenuateResidual(0.4, undefined)).toBe(0.4);
  });

  it("leaves the residual untouched for none", () => {
    expect(attenuateResidual(0.4, "none")).toBe(0.4);
  });

  it("leaves the residual untouched for shed — its effect is on the wait, not the outcome", () => {
    expect(attenuateResidual(0.4, "fail")).toBe(0.4);
  });

  it("removes the residual entirely for stale-cache", () => {
    expect(attenuateResidual(0.4, "stale-cache")).toBe(0);
  });

  it("removes the residual entirely for default-value", () => {
    expect(attenuateResidual(0.4, "default-value")).toBe(0);
  });

  it("stays at 0 with nothing to attenuate, whatever the fallback", () => {
    expect(attenuateResidual(0, "stale-cache")).toBe(0);
    expect(attenuateResidual(0, "fail")).toBe(0);
  });
});

describe("edgeContribution with a declared breaker", () => {
  const CIRCUIT_BREAKER = { errorRateThreshold: 0.5, openMs: 5000 };

  it("is unaffected when the breaker declares no open fraction", () => {
    const withBreaker = getEdgeBaseRps(
      edge({ circuitBreaker: CIRCUIT_BREAKER }),
      "default",
      100,
      undefined,
      undefined,
      false,
    );
    const withoutBreaker = getEdgeBaseRps(edge(), "default", 100, undefined, undefined, false);

    expect(withBreaker).toBe(withoutBreaker);
  });

  it("removes exactly the asserted fraction from what reaches the target", () => {
    const contribution = getEdgeBaseRps(
      edge({ circuitBreaker: { ...CIRCUIT_BREAKER, openShare: 0.3 } }),
      "default",
      100,
      undefined,
      undefined,
      false,
    );

    expect(contribution).toBeCloseTo(70, 9);
  });

  it("sends nothing downstream once the breaker is asserted open 100% of the time", () => {
    const contribution = getEdgeBaseRps(
      edge({ circuitBreaker: { ...CIRCUIT_BREAKER, openShare: 1 } }),
      "default",
      100,
      undefined,
      undefined,
      false,
    );

    expect(contribution).toBe(0);
  });
});

describe("isAwaited", () => {
  it("is true for every sync edge, awaited or not", () => {
    expect(isAwaited(edge({ mode: "sync" }))).toBe(true);
    expect(isAwaited(edge({ mode: "sync", awaited: true }))).toBe(true);
  });

  it("is false for a plain async edge", () => {
    expect(isAwaited(edge({ mode: "async" }))).toBe(false);
  });

  it("is true for an async edge only once awaited is explicitly set", () => {
    expect(isAwaited(edge({ mode: "async", awaited: true }))).toBe(true);
    expect(isAwaited(edge({ mode: "async", awaited: false }))).toBe(false);
  });
});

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
      const mean = toMean(p50, p99);
      expect(mean).toBeGreaterThan(p50);
      expect(mean).toBeLessThan(p99);
    });
  });

  it("is the exponential's mean when only the tail is stated", () => {
    expect(toMean(0, 460.5)).toBeCloseTo(100, 1);
  });

  it("is the value itself for a point mass", () => {
    expect(toMean(45, 45)).toBe(45);
    expect(toMean(0, 0)).toBe(0);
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

  it("reads a zero-width pair as the step it is, continuously", () => {
    /*
     * A service that always takes 18ms exceeds every threshold below 18 and
     * none above it. The exponential fallback answered as though its median
     * were 6.6× lower — 2.5% exceeding 8ms where the truth is all of them,
     * which is the unsafe direction — so a zero-width pair is fitted as a very
     * tight log-normal instead. scope-simulation-audit E2
     */
    expect(exceedance(18, 18, 1.5)).toBeCloseTo(1, 6);
    expect(exceedance(18, 18, 14)).toBeCloseTo(1, 6);
    expect(exceedance(18, 18, 18)).toBeCloseTo(0.5, 6);
    expect(exceedance(18, 18, 24)).toBeCloseTo(0, 6);

    /*
     * Continuous, which is the property a point mass would lose and the reason
     * this is a tight distribution rather than a step: `exceedance` feeds a
     * fixed point, and a function that jumps is one the iteration can straddle
     * without settling. Swept across the whole band rather than a fixed window,
     * because the band IS the ratio the pair is read as stating.
     */
    const swept = Array.from({ length: 201 }, (_, index) => exceedance(18, 18, 16 + index * 0.02));
    const jumps = swept.slice(1).map((rate, index) => Math.abs(rate - (swept[index] ?? 0)));

    expect(Math.max(...jumps)).toBeLessThan(0.05);
    swept.slice(1).forEach((rate, index) => {
      expect(rate).toBeLessThanOrEqual(swept[index] ?? 1);
    });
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
    expect(maxOfN(3, 18, { quantile: 0.5, parallelCalls: 1 })).toBe(3);
    expect(maxOfN(3, 18, { quantile: 0.99, parallelCalls: 1 })).toBe(18);
  });

  it("widens with N, and more at the tail than at the median in absolute terms", () => {
    const p50Widened = maxOfN(3, 18, { quantile: 0.5, parallelCalls: 3 });
    const p99Widened = maxOfN(3, 18, { quantile: 0.99, parallelCalls: 3 });

    expect(p50Widened).toBeGreaterThan(3);
    expect(p99Widened).toBeGreaterThan(18);
    expect(p99Widened - 18).toBeGreaterThan(p50Widened - 3);
  });

  it("does not widen a point mass — N identical calls finish together", () => {
    expect(maxOfN(18, 18, { quantile: 0.99, parallelCalls: 4 })).toBe(18);
    expect(maxOfN(18, 18, { quantile: 0.5, parallelCalls: 4 })).toBe(18);
  });

  it("matches the exponential closed form when only the tail is stated", () => {
    // ln(1 − 0.99^(1/2)) / ln(0.01) ≈ 1.15 — fanout 2 widens an exponential
    // p99 by about 15%.
    expect(maxOfN(0, 100, { quantile: 0.99, parallelCalls: 2 })).toBeCloseTo(115, 0);
  });

  it("reads a level between the tracks, which is what a breaker asks for", () => {
    /*
     * `edgeWaitMs` hands this the SURVIVING population's level rather than the
     * track's — a breaker rejecting a fifth leaves the rest carrying the whole
     * distribution, so their p99 sits at `(0.99 − 0.2)/0.8`. Nothing asked for
     * a level off a track until then, and the widening had to keep working
     * there.
     */
    const onTrack = maxOfN(3, 18, { quantile: 0.99, parallelCalls: 2 });
    const deeper = maxOfN(3, 18, { quantile: (0.99 - 0.2) / 0.8, parallelCalls: 2 });

    expect(deeper).toBeLessThan(onTrack);
    expect(deeper).toBeGreaterThan(18);
  });

  it("is monotone in N", () => {
    const swept = [1, 2, 4, 8].map((n) => maxOfN(3, 18, { quantile: 0.99, parallelCalls: n }));

    swept.slice(1).forEach((widened, index) => {
      expect(widened).toBeGreaterThan(swept[index] ?? Infinity);
    });
  });
});

/**
 * `edgeWaitMs` takes the target's PAIR and the track it is answering for, since
 * a retried total is a distribution rather than a scaled quantile. A degenerate
 * pair — p50 equal to p99 — is a point mass, which is what makes the arithmetic
 * below checkable by hand.
 */
const flat = (ms: number) => ({ p50Ms: ms, p99Ms: ms });
const P99 = 0.99;

describe("getEdgeWaitMs", () => {
  it("collapses to the target's full latency with no timeout and no retry", () => {
    expect(
      getEdgeWaitMs(edge(), "default", {
        target: flat(200),
        errorRate: 0,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(200);
  });

  it("charges nothing extra for a retry policy nothing is triggering", () => {
    // The correction that came before this one. A retry happens only if the
    // previous attempt failed, so an `attempts: 3` edge into a healthy
    // downstream service costs one attempt, not three. Charging the budget made
    // the tool report a bounded retry policy — the fix for a storm — as a
    // threefold latency regression.
    expect(
      getEdgeWaitMs(edge({ retry: { attempts: 3 } }), "default", {
        target: flat(200),
        errorRate: 0,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(200);
  });

  it("charges the whole budget once every attempt is certain to fail", () => {
    // Two decimals, and the reason is on `BISECTION_STEPS`: the search resolves
    // a bracket of `attempts x 4 x p99` — 2400ms here — to `2400 / 2^20`, about
    // two microseconds, forty times inside the tenth of a millisecond latency
    // is read at. Demanding more than the estimator claims would be fixing
    // the search rather than the answer.
    expect(
      getEdgeWaitMs(edge({ retry: { attempts: 3 } }), "default", {
        target: flat(200),
        errorRate: 1,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBeCloseTo(600, 2);
  });

  it("puts the TAIL of the attempt count in the tail, not the mean of it", () => {
    /*
     * The change. Half of calls fail, so a quarter of requests spend all three
     * attempts: 200ms each, 600ms in total, on 25% of traffic. The p99 is
     * therefore 600 — a request at the 99th percentile is deep inside that
     * quarter.
     *
     * This used to report 350, which is `E[attempts] × 200` — the MEAN number
     * of attempts against a quantile of the duration. A mean is the right
     * answer to a different question, and it was being reported on the p99
     * track. The median request makes one attempt and waits 200, which is what
     * the p50 says.
     */
    const retried = edge({ retry: { attempts: 3 } });

    expect(
      getEdgeWaitMs(retried, "default", {
        target: flat(200),
        errorRate: 0.5,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBeCloseTo(600, 2);
    expect(
      getEdgeWaitMs(retried, "default", {
        target: flat(200),
        errorRate: 0.5,
        quantile: 0.5,
        parallelCalls: 1,
      }),
    ).toBeCloseTo(200, 2);
  });

  it("truncates each attempt at the timeout before summing them", () => {
    // A timed-out attempt has spent the timeout, not the downstream service's
    // full latency, so three certain failures cost 3 × 50 rather than 3 × 200.
    expect(
      getEdgeWaitMs(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", {
        target: flat(200),
        errorRate: 1,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBeCloseTo(150, 2);
    expect(
      getEdgeWaitMs(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", {
        target: flat(200),
        errorRate: 0,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(50);
  });

  it("leaves the wait alone when the timeout is looser than the target's own latency", () => {
    expect(
      getEdgeWaitMs(edge({ timeoutMs: 500 }), "default", {
        target: flat(200),
        errorRate: 0,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(200);
  });

  it("reads a per-request-class timeout and retry policy independently", () => {
    const withByRequestClass = edge({
      timeoutMs: { byRequestClass: { reads: 10, writes: 100 } },
      retry: { byRequestClass: { reads: { attempts: 2 }, writes: { attempts: 1 } } },
    });

    expect(
      getEdgeWaitMs(withByRequestClass, "reads", {
        target: flat(200),
        errorRate: 1,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBeCloseTo(20, 4);
    expect(
      getEdgeWaitMs(withByRequestClass, "reads", {
        target: flat(200),
        errorRate: 0,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(10);
    expect(
      getEdgeWaitMs(withByRequestClass, "writes", {
        target: flat(200),
        errorRate: 1,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(100);
  });

  it("reads the breaker's rejected share as a point mass, not as a discount", () => {
    /*
     * A quarter of calls fail fast and pay nothing; the rest pay the full
     * 200ms. This asserted `0.75 × 200` — the MEAN of that mixture, returned as
     * a quantile, which is a wait no request in the design can experience. The
     * p99 of "a quarter at zero, three quarters at 200" is 200.
     *
     * The rejected share shifts the quantile instead: the remaining population
     * is read at `(q − f) / (1 − f)`, deeper into its own tail. Below `f` the
     * answer is the point mass itself.
     * scope-simulation-audit E1.
     */
    const withBreaker = edge({
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000, openShare: 0.25 },
    });
    const waitAt = (quantile: number) =>
      getEdgeWaitMs(withBreaker, "default", {
        target: flat(200),
        errorRate: 0,
        quantile,
        parallelCalls: 1,
      });

    expect(waitAt(P99)).toBeCloseTo(200, 9);
    expect(waitAt(0.5)).toBeCloseTo(200, 9);
    // Inside the rejected quarter: these callers waited nothing at all.
    expect(waitAt(0.2)).toBe(0);
    expect(waitAt(0.25)).toBe(0);
  });

  it("pays nothing once the breaker is asserted open 100% of the time", () => {
    const alwaysOpen = edge({
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000, openShare: 1 },
      retry: { attempts: 3 },
    });

    expect(
      getEdgeWaitMs(alwaysOpen, "default", {
        target: flat(200),
        errorRate: 1,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(0);
  });

  it("is unaffected when the breaker declares no open fraction", () => {
    const declaredNoFraction = edge({ circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 } });

    expect(
      getEdgeWaitMs(declaredNoFraction, "default", {
        target: flat(200),
        errorRate: 0.5,
        quantile: P99,
        parallelCalls: 1,
      }),
    ).toBe(
      getEdgeWaitMs(edge(), "default", {
        target: flat(200),
        errorRate: 0.5,
        quantile: P99,
        parallelCalls: 1,
      }),
    );
  });

  it("puts a shed fallback's fast failures in the mixture, not on the value", () => {
    /*
     * `fallback: "fail"` means the doomed final attempt fails fast rather than
     * paying for nothing, and that used to be applied as a ratio of expected
     * attempts MULTIPLIED into the quantile. At one attempt and a coin-flip
     * failure rate it reported half the target's p99 — the mean of "half at
     * zero, half at 200", handed back as a tail.
     * scope-simulation-audit E1.
     *
     * The skipped attempt is a slot in the attempt-count law now, so at one
     * attempt half the population pays nothing and the other half pays the
     * whole thing: the p99 of that is the survivors' 98th percentile, and on a
     * flat pair that is 200. Simulated against a mixture of 400k draws it
     * lands within 0.7% at every level.
     */
    const shedding = edge({ fallback: "fail" });
    const waitAt = (quantile: number) =>
      getEdgeWaitMs(shedding, "default", {
        target: flat(200),
        errorRate: 0.5,
        quantile,
        parallelCalls: 1,
      });

    expect(waitAt(P99)).toBeCloseTo(200, 2);
    // Exactly at the mass: half of callers waited nothing, so the median did.
    expect(waitAt(0.5)).toBeCloseTo(0, 4);
    expect(waitAt(0.2)).toBeCloseTo(0, 4);
  });

  it("reads the wait of an almost constant target as that of a constant one", () => {
    // MODEL.md §8 item 59: on a narrow step of the distribution the search stopped before it.
    const waitAt = (p99Ms: number, errorRate: number, quantile: number) =>
      getEdgeWaitMs(edge({ retry: { attempts: 3 } }), "default", {
        target: { p50Ms: 10, p99Ms },
        errorRate,
        quantile,
        parallelCalls: 1,
      });

    for (const errorRate of [0.02, 0.2, 0.6]) {
      for (const quantile of [0.5, 0.9, 0.97, P99]) {
        const constant = waitAt(10, errorRate, quantile);
        expect(waitAt(10.00001, errorRate, quantile)).toBeCloseTo(constant, 2);
        expect(waitAt(10.0001, errorRate, quantile)).toBeCloseTo(constant, 2);
      }
    }
  });

  it("reads a shed fallback's wait the same under a timeout that cannot fire", () => {
    // MODEL.md §8 item 48: a 10⁹ ms timeout made the search stop at a bracket of
    // about a second, and the wait read 0.
    const waitAt = (timeoutMs: number | undefined, quantile: number) =>
      getEdgeWaitMs(
        edge({ fallback: "fail", ...(timeoutMs === undefined ? {} : { timeoutMs }) }),
        "default",
        {
          target: { p50Ms: 10, p99Ms: 60 },
          errorRate: 0.0002,
          quantile,
          parallelCalls: 1,
        },
      );

    // Absent and 0 or less both mean that the caller waits forever, so they read the same.
    for (const timeoutMs of [0, -5]) {
      expect(waitAt(timeoutMs, 0.5)).toBe(waitAt(undefined, 0.5));
      expect(waitAt(timeoutMs, P99)).toBe(waitAt(undefined, P99));
    }
    for (const timeoutMs of [1e8, 1e9]) {
      expect(waitAt(timeoutMs, 0.5)).toBeCloseTo(waitAt(undefined, 0.5), 3);
      expect(waitAt(timeoutMs, P99)).toBeCloseTo(waitAt(undefined, P99), 3);
    }
    expect(waitAt(undefined, P99)).toBeCloseTo(60, 0);
  });

  it("splits a retry budget into two populations rather than averaging them", () => {
    /*
     * A budget stops retrying once the ratio is spent, so some requests follow
     * the whole policy and the rest get one attempt — two laws over attempt
     * counts, not one law scaled. The wait used to scale the unbudgeted
     * quantile by the ratio of expected attempts, which understated the p99 by
     * 9% against the mixture.
     *
     * The bound is what makes this readable without fixing the estimator: a
     * budget can only ever move the wait DOWN from the unbudgeted policy and
     * never below what a single attempt costs, because the population it
     * changes is the one that would have retried.
     */
    const target = { p50Ms: 60, p99Ms: 200 };
    const waitFor = (budget?: number) =>
      getEdgeWaitMs(
        edge({ retry: { attempts: 3, ...(budget === undefined ? {} : { budgetShare: budget }) } }),
        "default",
        {
          target,
          errorRate: 0.5,
          quantile: P99,
          parallelCalls: 1,
        },
      );

    const unbudgeted = waitFor();
    const budgeted = waitFor(0.5);

    expect(budgeted).toBeLessThan(unbudgeted);
    expect(budgeted).toBeGreaterThan(target.p99Ms);
    // A budget bigger than the policy can spend changes nothing at all.
    expect(waitFor(99)).toBeCloseTo(unbudgeted, 4);
  });

  it("retries each of a fan-out's calls, not the batch", () => {
    /*
     * Load and failure have always retried the N calls independently —
     * `advanceIteration` multiplies the edge's contribution, `getFanoutErrorRate`
     * compounds the residual per call. The WAIT was the one axis modelling
     * something else: it widened the target pair to the slowest of N first and
     * retried THAT, so one attempt was a whole batch. Measured against a
     * simulation of the per-call process the batch reading ran p50 −14% and p99
     * +12%; the per-call one holds within 1.2% at every case, fan-out 8
     * included. scope-simulation-audit E3.
     *
     * The batch reading is reconstructed here rather than described, because
     * the two forms agree wherever retries do not actually happen and a single
     * number would pass under either.
     */
    const target = { p50Ms: 20, p99Ms: 100 };
    const retried = edge({ retry: { attempts: 3 } });
    const perCall = (errorRate: number) =>
      getEdgeWaitMs(retried, "default", { target, errorRate, quantile: P99, parallelCalls: 3 });
    const asBatch = (errorRate: number) =>
      getEdgeWaitMs(retried, "default", {
        target: {
          p50Ms: maxOfN(target.p50Ms, target.p99Ms, { quantile: 0.5, parallelCalls: 3 }),
          p99Ms: maxOfN(target.p50Ms, target.p99Ms, { quantile: P99, parallelCalls: 3 }),
        },
        errorRate,
        quantile: P99,
        parallelCalls: 1,
      });

    // Where retries are vanishingly rare the two are the same answer, which is
    // why the shipped corpus does not move: its one fanned-out retried edge
    // runs at a base error rate of 0.01%.
    expect(perCall(0.0001)).toBeCloseTo(asBatch(0.0001), 1);
    // Where they happen, retrying a batch charges every call for the slowest
    // one's bad luck, over and over.
    expect(perCall(0.3)).toBeLessThan(asBatch(0.3) * 0.95);
  });

  it("stays between one attempt and the whole budget, whatever the inputs", () => {
    // The bound the estimator must never leave: a caller cannot wait less than
    // one truncated attempt, nor more than every attempt it is allowed.
    const cases = [0.1, 0.4, 0.7, 0.95, 1].flatMap((failure) =>
      [2, 3, 5].flatMap((attempts) =>
        [undefined, 30, 150].map((timeoutMs) => ({ failure, attempts, timeoutMs })),
      ),
    );

    cases.forEach(({ failure, attempts, timeoutMs }) => {
      const target = { p50Ms: 60, p99Ms: 200 };
      const retried = edge({ retry: { attempts }, ...(timeoutMs ? { timeoutMs } : {}) });
      const wait = getEdgeWaitMs(retried, "default", {
        target: target,
        errorRate: failure,
        quantile: P99,
        parallelCalls: 1,
      });
      const one = timeoutMs === undefined ? target.p99Ms : Math.min(target.p99Ms, timeoutMs);

      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(attempts * one * 1.000001);
    });
  });
});

describe("getEdgeTimeoutRate", () => {
  it("is zero when the caller declares no timeout, rather than an error", () => {
    // Waiting forever is a real configuration, not a missing value.
    expect(getEdgeTimeoutRate(edge(), "default", { p50Ms: 20, p99Ms: 200 })).toBe(0);
  });

  it("fires one percent of the time at the target's own p99, whatever the pair's width", () => {
    // The calibration both tail models share — it is what a p99 MEANS — so
    // moving from one assumed shape to the fitted pair holds this point still.
    expect(
      getEdgeTimeoutRate(edge({ timeoutMs: 200 }), "default", { p50Ms: 20, p99Ms: 200 }),
    ).toBeCloseTo(0.01, 4);
    expect(
      getEdgeTimeoutRate(edge({ timeoutMs: 200 }), "default", { p50Ms: 90, p99Ms: 200 }),
    ).toBeCloseTo(0.01, 4);
  });

  it("respects the declared tail: the wider pair keeps failing past the p99", () => {
    const wide = getEdgeTimeoutRate(edge({ timeoutMs: 400 }), "default", { p50Ms: 20, p99Ms: 200 });
    const tight = getEdgeTimeoutRate(edge({ timeoutMs: 400 }), "default", {
      p50Ms: 90,
      p99Ms: 200,
    });

    expect(wide).toBeGreaterThan(tight);
  });
});

describe("the network cost of an edge", () => {
  /**
   * A property of the LINK, not of the traffic on it — which is why it is the
   * one numeric edge field that is not `byRequestClass`, and why every assertion
   * here reads as a constant shift rather than as a distribution change.
   *
   * The motivating case is not exotic. A design whose services sit in one rack
   * and the same design split across an ocean were indistinguishable to this
   * solver: both reported the same p99, which falsifies the claim that the tool
   * finds "sync chains that can't meet a latency budget".
   */

  describe("what it does to the wait", () => {
    const target = { p50Ms: 20, p99Ms: 200 };
    const call = { target, errorRate: 0, quantile: 0.99, parallelCalls: 1 };

    it("is absent by default, so a design written before it is untouched", () => {
      expect(getEdgeWaitMs(edge(), "default", call)).toBe(200);
    });

    it("adds to the wait, exactly and on both tracks", () => {
      // A constant is a constant: it moves the median and the tail by the same
      // amount, because it has no spread of its own to convolve.
      expect(getEdgeWaitMs(edge({ networkMs: 70 }), "default", call)).toBeCloseTo(270, 9);
      expect(
        getEdgeWaitMs(edge({ networkMs: 70 }), "default", {
          ...call,
          quantile: 0.5,
          parallelCalls: 1,
        }),
      ).toBeCloseTo(90, 9);
    });

    it("is inside the timeout truncation rather than added after it", () => {
      // A call that spent its whole budget crossing the Atlantic and timed out
      // waited T, not `rtt + T`. Adding the network cost afterwards would
      // report a wait longer than the timeout that bounds it.
      expect(getEdgeWaitMs(edge({ networkMs: 70, timeoutMs: 100 }), "default", call)).toBe(100);
    });
  });

  describe("what it does to the timeout", () => {
    const target = { p50Ms: 20, p99Ms: 200 };

    it("leaves the target only what the wire does not take", () => {
      /*
       * The timer starts when the caller sends, so the threshold the service
       * has to beat is `T − rtt`. Exact rather than approximate:
       * `P(rtt + X > T) = P(X > T − rtt)` for a constant `rtt`, so a 30ms wire
       * under a 230ms budget fires at exactly the rate a 200ms budget does with
       * no wire at all — one percent, the target's own p99.
       */
      expect(
        getEdgeTimeoutRate(edge({ networkMs: 30, timeoutMs: 230 }), "default", target),
      ).toBeCloseTo(0.01, 4);
      expect(getEdgeTimeoutRate(edge({ timeoutMs: 200 }), "default", target)).toBeCloseTo(0.01, 4);
    });

    it("fires more often as the wire eats the budget", () => {
      const near = getEdgeTimeoutRate(edge({ networkMs: 5, timeoutMs: 200 }), "default", target);
      const far = getEdgeTimeoutRate(edge({ networkMs: 90, timeoutMs: 200 }), "default", target);

      expect(far).toBeGreaterThan(near);
      expect(near).toBeGreaterThan(0.01);
    });

    it("times out everything when the budget is inside the round trip", () => {
      /*
       * Not a misconfiguration to be forgiven — it is the real failure mode of
       * a budget measured in one region and then deployed across an ocean. The
       * service never gets a chance to answer, so the rate is 1 rather than
       * whatever a negative threshold would have produced.
       */
      expect(getEdgeTimeoutRate(edge({ networkMs: 120, timeoutMs: 100 }), "default", target)).toBe(
        1,
      );
      expect(getEdgeTimeoutRate(edge({ networkMs: 100, timeoutMs: 100 }), "default", target)).toBe(
        1,
      );
    });

    it("still waits forever when no timeout is declared", () => {
      expect(getEdgeTimeoutRate(edge({ networkMs: 70 }), "default", target)).toBe(0);
    });
  });

  describe("what it does to a retried call", () => {
    const target = { p50Ms: 20, p99Ms: 60 };

    it("is paid on every attempt, not once for the call", () => {
      // Each attempt is its own round trip. Two attempts across a 40ms wire
      // spend 80ms on the network alone, which is what separates a retry over
      // a LAN from the same policy over a WAN.
      const near = getEdgeWaitMs(edge({ retry: { attempts: 2 } }), "default", {
        target,
        errorRate: 0.5,
        quantile: 0.99,
        parallelCalls: 1,
      });
      const far = getEdgeWaitMs(edge({ networkMs: 40, retry: { attempts: 2 } }), "default", {
        target,
        errorRate: 0.5,
        quantile: 0.99,
        parallelCalls: 1,
      });

      expect(far - near).toBeGreaterThan(40);
    });

    it("charges the whole budget per attempt when the wire is longer than it", () => {
      /*
       * The guard in `attemptMoments`, and it is not defensive. The service's
       * share of the budget is `T − rtt`, which goes NEGATIVE here — and a
       * log-normal truncated at a negative cap is `Math.log` of a negative
       * number, so every moment is `NaN`. Measured without the guard, the
       * answer is not `NaN` but **zero**: `NaN < quantile` is false at every
       * bisection step, so the bracket never moves off its floor and a call
       * that spends its entire budget three times over is reported as free.
       * A visible `NaN` would have been the kinder failure.
       *
       * What actually happens is simpler than the arithmetic: every attempt
       * spends the entire timeout and gets no answer. Three attempts at a 90%
       * failure rate almost always uses all three, so the p99 is three budgets.
       */
      const wait = getEdgeWaitMs(
        edge({ networkMs: 120, timeoutMs: 100, retry: { attempts: 3 } }),
        "default",
        { target, errorRate: 0.9, quantile: 0.99, parallelCalls: 1 },
      );

      expect(Number.isFinite(wait)).toBe(true);
      expect(wait).toBeCloseTo(300, 2);
    });

    it("never reports a total past what the timeouts allow", () => {
      // The hard bound the bisection bracket rests on: every attempt is capped
      // at T whatever the wire costs, so three of them cannot pass 3T.
      const wait = getEdgeWaitMs(
        edge({ networkMs: 70, timeoutMs: 100, retry: { attempts: 3 } }),
        "default",
        { target, errorRate: 0.9, quantile: 0.99, parallelCalls: 1 },
      );

      expect(wait).toBeLessThanOrEqual(300);
    });
  });
});
