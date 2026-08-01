import { describe, expect, it } from "vitest";

import { fanoutAmplifiedFailure, waitMsFor } from "@/engine/solver/resolve";

import type { Edge } from "@/engine/schema";

/**
 * Direct tests of the two formulas step 5 (docs/MILESTONE-2.md) adds to the
 * post-order walk, in the tradition of `tests/failure.test.ts` — isolated
 * from the load/failure coupling a full `solve()` scene would introduce.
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
    expect(waitMsFor(edge(), "default", 200)).toBe(200);
  });

  it("multiplies by attempts when a retry policy is set", () => {
    expect(waitMsFor(edge({ retry: { attempts: 3 } }), "default", 200)).toBe(600);
  });

  it("truncates the wait at the timeout, per attempt", () => {
    // min(200, 50) × 3 attempts, not 200 × 3 — a timed-out attempt has spent
    // the timeout, not the callee's full latency.
    expect(waitMsFor(edge({ retry: { attempts: 3 }, timeoutMs: 50 }), "default", 200)).toBe(150);
  });

  it("leaves the wait alone when the timeout is looser than the target's own latency", () => {
    expect(waitMsFor(edge({ timeoutMs: 500 }), "default", 200)).toBe(200);
  });

  it("reads a per-class timeout and retry policy independently", () => {
    const withPerClass = edge({
      timeoutMs: { byClass: { reads: 10, writes: 100 } },
      retry: { byClass: { reads: { attempts: 2 }, writes: { attempts: 1 } } },
    });

    expect(waitMsFor(withPerClass, "reads", 200)).toBe(20);
    expect(waitMsFor(withPerClass, "writes", 200)).toBe(100);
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
