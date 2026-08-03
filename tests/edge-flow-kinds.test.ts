import { describe, expect, it } from "vitest";

import { flowKindsOf } from "@/render/edge-layer";

import type { EdgeState } from "@/engine/schema";

const stateWith = (byClass: EdgeState["byClass"]): EdgeState => ({
  attemptedRps: Object.values(byClass ?? {}).reduce((sum, each) => sum + each.attemptedRps, 0),
  baseRps: 0,
  ...(byClass ? { byClass } : {}),
  amplification: 1,
  timeoutRate: 0,
  breakerOpen: false,
});

const WRITES = new Set(["writes"]);

/**
 * The edge colour is driven by the solver's per-class rates rather than by
 * `Edge.carries` directly, and these are the three cases that made that the
 * right source: an omitted `carries` means all classes, a declared class can be
 * carried at zero, and a workload can name its write class anything.
 */
describe("the kinds flowing on an edge", () => {
  it("reads a mixed edge as both, which is what draws two trains", () => {
    const kinds = flowKindsOf(
      stateWith({
        default: { attemptedRps: 1400, baseRps: 1400 },
        writes: { attemptedRps: 600, baseRps: 600 },
      }),
      WRITES,
    );

    expect(kinds).toEqual({ reads: true, writes: true });
  });

  it("reads a write-only edge as writes alone", () => {
    expect(flowKindsOf(stateWith({ writes: { attemptedRps: 600, baseRps: 600 } }), WRITES)).toEqual(
      {
        reads: false,
        writes: true,
      },
    );
  });

  it("ignores a class carried at zero, because nothing is flowing on it", () => {
    // `carries` can name a class the branch never routes any of — a `share` of
    // zero, or a source that cannot reach this edge. Colouring by set membership
    // would have painted this magenta with no write traffic on it at all.
    expect(
      flowKindsOf(
        stateWith({
          default: { attemptedRps: 1400, baseRps: 1400 },
          writes: { attemptedRps: 0, baseRps: 0 },
        }),
        WRITES,
      ),
    ).toEqual({ reads: true, writes: false });
  });

  it("treats an unnamed class as a read, the default `kind` itself takes", () => {
    // A workload spelling its write class `mutations` and this set knowing only
    // `writes` must not fail closed into "no kinds at all" — an edge with no
    // train would look like an edge with no traffic.
    expect(
      flowKindsOf(stateWith({ mutations: { attemptedRps: 600, baseRps: 600 } }), WRITES),
    ).toEqual({ reads: true, writes: false });
  });

  it("falls back to a read with no breakdown at all", () => {
    expect(flowKindsOf(stateWith(undefined), WRITES)).toEqual({ reads: true, writes: false });
  });
});
