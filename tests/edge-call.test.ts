import { describe, expect, it } from "vitest";

import { attenuateResidual, edgeTimeoutRate, edgeWaitMs } from "@/simulation/solver/edge-call";

import type { Edge } from "@/design/design";

/**
 * Direct tests of one edge's arithmetic, in the tradition of
 * `tests/failure.test.ts` — isolated from the load/failure coupling and the
 * recursive walk a full `solve()` design would introduce.
 */

const edge = (patch: Partial<Edge> = {}): Edge => ({
  id: "e",
  from: { node: "a" },
  to: { node: "b" },
  mode: "sync",
  fanout: 1,
  ...patch,
});

describe("edgeWaitMs", () => {
  it("collapses to the target's full latency with no timeout and no retry", () => {
    expect(edgeWaitMs(edge(), "default", 200, 0)).toBe(200);
  });

  it("charges nothing extra for a retry policy nothing is triggering", () => {
    // The correction. A retry happens only if the previous attempt failed, so
    // an `attempts: 3` edge into a healthy callee costs one attempt, not three.
    // Charging the budget made the tool report a bounded retry policy — the fix
    // for a storm — as a threefold latency regression.
    expect(edgeWaitMs(edge({ retry: { attempts: 3 } }), "default", 200, 0)).toBe(200);
  });

  it("charges the whole budget once every attempt is certain to fail", () => {
    expect(edgeWaitMs(edge({ retry: { attempts: 3 } }), "default", 200, 1)).toBe(600);
  });

  it("charges the expected number of attempts in between", () => {
    // The same geometric series `attemptMultiplier` applies to load, so a
    // design's latency and its throughput agree about how many calls were made:
    // (1 − 0.5³)/(1 − 0.5) = 1.75 attempts.
    expect(edgeWaitMs(edge({ retry: { attempts: 3 } }), "default", 200, 0.5)).toBeCloseTo(350, 9);
  });

  it("truncates the wait at the timeout, per attempt", () => {
    // A timed-out attempt has spent the timeout, not the callee's full latency,
    // so the per-attempt cost is min(200, 50) before the multiplier applies.
    expect(edgeWaitMs(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", 200, 1)).toBe(
      150,
    );
    expect(edgeWaitMs(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", 200, 0)).toBe(50);
  });

  it("leaves the wait alone when the timeout is looser than the target's own latency", () => {
    expect(edgeWaitMs(edge({ timeoutMs: 500 }), "default", 200, 0)).toBe(200);
  });

  it("reads a per-class timeout and retry policy independently", () => {
    const withPerClass = edge({
      timeoutMs: { byClass: { reads: 10, writes: 100 } },
      retry: { byClass: { reads: { attempts: 2 }, writes: { attempts: 1 } } },
    });

    expect(edgeWaitMs(withPerClass, "reads", 200, 1)).toBe(20);
    expect(edgeWaitMs(withPerClass, "reads", 200, 0)).toBe(10);
    expect(edgeWaitMs(withPerClass, "writes", 200, 1)).toBe(100);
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

describe("attenuateResidual", () => {
  it("leaves the residual untouched when no fallback is declared", () => {
    expect(attenuateResidual(0.4, undefined)).toBe(0.4);
  });

  it("leaves the residual untouched for none", () => {
    expect(attenuateResidual(0.4, "none")).toBe(0.4);
  });

  it("leaves the residual untouched for shed — its effect is on the wait, not the outcome", () => {
    expect(attenuateResidual(0.4, "shed")).toBe(0.4);
  });

  it("removes the residual entirely for stale_cache", () => {
    expect(attenuateResidual(0.4, "stale_cache")).toBe(0);
  });

  it("removes the residual entirely for default_value", () => {
    expect(attenuateResidual(0.4, "default_value")).toBe(0);
  });

  it("stays at 0 with nothing to attenuate, whatever the fallback", () => {
    expect(attenuateResidual(0, "stale_cache")).toBe(0);
    expect(attenuateResidual(0, "shed")).toBe(0);
  });
});
