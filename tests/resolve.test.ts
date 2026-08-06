import { describe, expect, it } from "vitest";

import { edgeTimeoutRate, fanoutAmplifiedFailure, waitMsFor } from "@/simulation/solver/resolve";

import type { Edge } from "@/design/design";

/**
 * Direct tests of the two formulas step 5 (docs/MILESTONE-2.md) adds to the
 * post-order walk, in the tradition of `tests/failure.test.ts` — isolated
 * from the load/failure coupling a full `solve()` design would introduce.
 */

const edge = (patch: Partial<Edge> = {}): Edge => ({
  id: "e",
  from: { node: "a" },
  to: { node: "b" },
  mode: "sync",
  fanout: 1,
  ...patch,
});

describe("waitMsFor", () => {
  it("collapses to the target's full latency with no timeout and no retry", () => {
    expect(waitMsFor(edge(), "default", 200, 0)).toBe(200);
  });

  it("charges nothing extra for a retry policy nothing is triggering", () => {
    // The correction. A retry happens only if the previous attempt failed, so
    // an `attempts: 3` edge into a healthy callee costs one attempt, not three.
    // Charging the budget made the tool report a bounded retry policy — the fix
    // for a storm — as a threefold latency regression.
    expect(waitMsFor(edge({ retry: { attempts: 3 } }), "default", 200, 0)).toBe(200);
  });

  it("charges the whole budget once every attempt is certain to fail", () => {
    expect(waitMsFor(edge({ retry: { attempts: 3 } }), "default", 200, 1)).toBe(600);
  });

  it("charges the expected number of attempts in between", () => {
    // The same geometric series `attemptMultiplier` applies to load, so a
    // design's latency and its throughput agree about how many calls were made:
    // (1 − 0.5³)/(1 − 0.5) = 1.75 attempts.
    expect(waitMsFor(edge({ retry: { attempts: 3 } }), "default", 200, 0.5)).toBeCloseTo(350, 9);
  });

  it("truncates the wait at the timeout, per attempt", () => {
    // A timed-out attempt has spent the timeout, not the callee's full latency,
    // so the per-attempt cost is min(200, 50) before the multiplier applies.
    expect(waitMsFor(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", 200, 1)).toBe(150);
    expect(waitMsFor(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", 200, 0)).toBe(50);
  });

  it("leaves the wait alone when the timeout is looser than the target's own latency", () => {
    expect(waitMsFor(edge({ timeoutMs: 500 }), "default", 200, 0)).toBe(200);
  });

  it("reads a per-class timeout and retry policy independently", () => {
    const withPerClass = edge({
      timeoutMs: { byClass: { reads: 10, writes: 100 } },
      retry: { byClass: { reads: { attempts: 2 }, writes: { attempts: 1 } } },
    });

    expect(waitMsFor(withPerClass, "reads", 200, 1)).toBe(20);
    expect(waitMsFor(withPerClass, "reads", 200, 0)).toBe(10);
    expect(waitMsFor(withPerClass, "writes", 200, 1)).toBe(100);
  });
});

describe("edgeTimeoutRate", () => {
  it("is zero when the caller declares no timeout, rather than an error", () => {
    // Waiting forever is a real configuration, not a missing value.
    expect(edgeTimeoutRate(edge(), "default", { p50Ms: 20, p99Ms: 200 })).toBe(0);
  });

  it("fires one percent of the time at the target's own p99, whatever the pair's width", () => {
    // The calibration both tail models share — it is what a p99 MEANS — so
    // moving from one assumed shape to the fitted pair holds this point still.
    expect(
      edgeTimeoutRate(edge({ timeoutMs: 200 }), "default", { p50Ms: 20, p99Ms: 200 }),
    ).toBeCloseTo(0.01, 4);
    expect(
      edgeTimeoutRate(edge({ timeoutMs: 200 }), "default", { p50Ms: 90, p99Ms: 200 }),
    ).toBeCloseTo(0.01, 4);
  });

  it("respects the declared tail: the wider pair keeps failing past the p99", () => {
    const wide = edgeTimeoutRate(edge({ timeoutMs: 400 }), "default", { p50Ms: 20, p99Ms: 200 });
    const tight = edgeTimeoutRate(edge({ timeoutMs: 400 }), "default", { p50Ms: 90, p99Ms: 200 });

    expect(wide).toBeGreaterThan(tight);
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
