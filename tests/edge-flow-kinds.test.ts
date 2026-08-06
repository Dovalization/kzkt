import { describe, expect, it } from "vitest";

import { flowKindsOf, flowTracksOf } from "@/board/edge-marks";

import type { EdgeState } from "@/simulation/output";

/**
 * Rates only. `byClass` also carries a per-class `timeoutRate`, and these cases
 * are about which classes are MOVING — filling it in at every call site would
 * put a number in the fixture that no assertion here reads.
 */
type ClassRates = Record<string, { attemptedRps: number; baseRps: number }>;

const stateWith = (byClass: ClassRates | undefined): EdgeState => ({
  attemptedRps: Object.values(byClass ?? {}).reduce((sum, each) => sum + each.attemptedRps, 0),
  baseRps: 0,
  ...(byClass
    ? {
        byClass: Object.fromEntries(
          Object.entries(byClass).map(([classId, rates]) => [
            classId,
            { ...rates, timeoutRate: 0 },
          ]),
        ),
      }
    : {}),
  amplification: 1,
  timeoutRate: 0,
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

    expect(kinds).toEqual({ hasReads: true, hasWrites: true });
  });

  it("reads a write-only edge as writes alone", () => {
    expect(flowKindsOf(stateWith({ writes: { attemptedRps: 600, baseRps: 600 } }), WRITES)).toEqual(
      {
        hasReads: false,
        hasWrites: true,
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
    ).toEqual({ hasReads: true, hasWrites: false });
  });

  it("treats an unnamed class as a read, the default `kind` itself takes", () => {
    // A workload spelling its write class `mutations` and this set knowing only
    // `writes` must not fail closed into "no kinds at all" — an edge with no
    // train would look like an edge with no traffic.
    expect(
      flowKindsOf(stateWith({ mutations: { attemptedRps: 600, baseRps: 600 } }), WRITES),
    ).toEqual({ hasReads: true, hasWrites: false });
  });

  it("falls back to a read with no breakdown at all", () => {
    expect(flowKindsOf(stateWith(undefined), WRITES)).toEqual({
      hasReads: true,
      hasWrites: false,
    });
  });
});

/**
 * The tracks an edge draws, and the health each one carries.
 *
 * This is the reason the per-class `timeoutRate` was published. An edge has ONE
 * headline `timeoutRate` and ONE `amplification`, both averaged across every
 * class it carries — so a cache edge whose writes are timing out while its reads
 * sail through reports a single blended number. Two tracks, each with its own
 * health, is the only shape that can say which half is which.
 */
describe("the tracks an edge draws", () => {
  const trackFor = (state: EdgeState, kind: "read" | "write") =>
    flowTracksOf(state, WRITES).find((track) => track.kind === kind);

  it("draws one read track for a workload with no class breakdown", () => {
    // The single-class case: the edge's own headline IS the one track's health,
    // because there is nothing to average over.
    const tracks = flowTracksOf(
      { attemptedRps: 100, baseRps: 80, amplification: 1.25, timeoutRate: 0.4 },
      WRITES,
    );

    expect(tracks).toEqual([{ kind: "read", losing: 0.4, amplifying: 1.25, attemptedRps: 100 }]);
  });

  it("keeps one kind's losses off the other's track", () => {
    /*
     * The claim the whole change exists to make. Writes are timing out at 40%
     * and reads at nothing; the edge's blended headline would be 12%, which
     * describes neither.
     */
    const state = stateWith({
      default: { attemptedRps: 700, baseRps: 700 },
      writes: { attemptedRps: 300, baseRps: 300 },
    });
    const withLosses: EdgeState = {
      ...state,
      byClass: {
        default: { attemptedRps: 700, baseRps: 700, timeoutRate: 0 },
        writes: { attemptedRps: 300, baseRps: 300, timeoutRate: 0.4 },
      },
    };

    expect(trackFor(withLosses, "read")?.losing).toBe(0);
    expect(trackFor(withLosses, "write")?.losing).toBeCloseTo(0.4, 9);
  });

  it("weights within a kind rather than across all classes", () => {
    // Two read classes of unequal size: the read track's rate is theirs alone,
    // attempt-weighted, and the write class does not enter it.
    const state: EdgeState = {
      attemptedRps: 1000,
      baseRps: 1000,
      amplification: 1,
      timeoutRate: 0,
      byClass: {
        default: { attemptedRps: 750, baseRps: 750, timeoutRate: 0.2 },
        analytics: { attemptedRps: 250, baseRps: 250, timeoutRate: 0.6 },
        writes: { attemptedRps: 1000, baseRps: 1000, timeoutRate: 1 },
      },
    };

    // (0.2·750 + 0.6·250) / 1000 = 0.3
    expect(trackFor(state, "read")?.losing).toBeCloseTo(0.3, 9);
  });

  it("amplifies per kind, from rates the breakdown already carried", () => {
    const state: EdgeState = {
      attemptedRps: 1400,
      baseRps: 1000,
      amplification: 1.4,
      timeoutRate: 0,
      byClass: {
        default: { attemptedRps: 500, baseRps: 500, timeoutRate: 0 },
        writes: { attemptedRps: 900, baseRps: 500, timeoutRate: 0 },
      },
    };

    expect(trackFor(state, "read")?.amplifying).toBe(1);
    expect(trackFor(state, "write")?.amplifying).toBeCloseTo(1.8, 9);
  });

  it("draws no track for a kind that is declared but not moving", () => {
    // What makes unticking `carries` visible: the track follows the rates, so
    // routing writes around a cache removes the write track.
    const state: EdgeState = {
      attemptedRps: 500,
      baseRps: 500,
      amplification: 1,
      timeoutRate: 0,
      byClass: {
        default: { attemptedRps: 500, baseRps: 500, timeoutRate: 0 },
        writes: { attemptedRps: 0, baseRps: 0, timeoutRate: 0 },
      },
    };

    expect(flowTracksOf(state, WRITES).map((track) => track.kind)).toEqual(["read"]);
  });

  it("puts reads first, so a write track is the one that appears", () => {
    const both = stateWith({
      default: { attemptedRps: 100, baseRps: 100 },
      writes: { attemptedRps: 100, baseRps: 100 },
    });

    expect(flowTracksOf(both, WRITES).map((track) => track.kind)).toEqual(["read", "write"]);
  });
});
