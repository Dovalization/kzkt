import { describe, expect, it } from "vitest";

import { getFlowKinds, getFlowTracks } from "@/board/edge-badges";

import type { EdgeState } from "kzkt/simulation/output";

/** No failures and no working: the fields these cases do not read. */
const NOTHING_FAILS = {
  errorRate: 0,
  errorBreakdown: { breakerRejectedRate: 0, targetFailedRate: 0, timedOutRate: 0 },
};
const NO_WORKING = { equation: "", terms: [], result: 0 };
const UNREAD = {
  ...NOTHING_FAILS,
  derivations: { baseRps: NO_WORKING, amplification: NO_WORKING, errorRate: NO_WORKING },
};

/**
 * Rates only. `byRequestClass` also carries a per request class `timeoutRate`, and these
 * cases are about which request classes are MOVING — filling it in at every call
 * site would put a number in the fixture that no assertion here reads.
 */
type RequestClassRates = Record<string, { attemptedRps: number; baseRps: number }>;

const stateWith = (byRequestClass: RequestClassRates | undefined): EdgeState => ({
  attemptedRps: Object.values(byRequestClass ?? {}).reduce(
    (sum, each) => sum + each.attemptedRps,
    0,
  ),
  baseRps: 0,
  ...(byRequestClass
    ? {
        byRequestClass: Object.fromEntries(
          Object.entries(byRequestClass).map(([requestClassId, rates]) => [
            requestClassId,
            { ...rates, timeoutRate: 0, ...NOTHING_FAILS },
          ]),
        ),
      }
    : {}),
  amplification: 1,
  timeoutRate: 0,
  holdsCallerPool: false,
  ...UNREAD,
});

const WRITES = new Set(["writes"]);

/**
 * The edge colour is driven by the solver's per request class rates rather than by
 * `Edge.carries` directly, and these are the three cases that made that the
 * right source: an omitted `carries` means all request classes, a declared request class
 * can be carried at zero, and a workload can name its write request class
 * anything.
 */
describe("the kinds flowing on an edge", () => {
  it("reads a mixed edge as both, which is what draws two trains", () => {
    const kinds = getFlowKinds(
      stateWith({
        default: { attemptedRps: 1400, baseRps: 1400 },
        writes: { attemptedRps: 600, baseRps: 600 },
      }),
      WRITES,
    );

    expect(kinds).toEqual({ hasReads: true, hasWrites: true });
  });

  it("reads a write-only edge as writes alone", () => {
    expect(
      getFlowKinds(stateWith({ writes: { attemptedRps: 600, baseRps: 600 } }), WRITES),
    ).toEqual({
      hasReads: false,
      hasWrites: true,
    });
  });

  it("ignores a request class carried at zero, because nothing is flowing on it", () => {
    // `carries` can name a request class the branch never routes any of — a
    // `share` of zero, or a source that cannot reach this edge. Colouring by
    // set membership would have painted this magenta with no write traffic
    // on it at all.
    expect(
      getFlowKinds(
        stateWith({
          default: { attemptedRps: 1400, baseRps: 1400 },
          writes: { attemptedRps: 0, baseRps: 0 },
        }),
        WRITES,
      ),
    ).toEqual({ hasReads: true, hasWrites: false });
  });

  it("treats an unnamed request class as a read, the default `kind` itself takes", () => {
    // A workload spelling its write request class `mutations` and this set knowing
    // only `writes` must not fail closed into "no kinds at all" — an edge
    // with no train would look like an edge with no traffic.
    expect(
      getFlowKinds(stateWith({ mutations: { attemptedRps: 600, baseRps: 600 } }), WRITES),
    ).toEqual({ hasReads: true, hasWrites: false });
  });

  it("falls back to a read with no breakdown at all", () => {
    expect(getFlowKinds(stateWith(undefined), WRITES)).toEqual({
      hasReads: true,
      hasWrites: false,
    });
  });
});

/**
 * The tracks an edge draws, and the health each one carries.
 *
 * An edge has ONE headline `errorRate` and ONE `amplification`, both averaged
 * across every request class it carries — so a cache edge whose writes are
 * failing while its reads sail through reports a single blended number. Two
 * tracks, each with its own health, is the only shape that can say which
 * half is which.
 */
describe("the tracks an edge draws", () => {
  const trackFor = (state: EdgeState, kind: "read" | "write") =>
    getFlowTracks(state, WRITES).find((track) => track.kind === kind);

  it("draws one read track for a workload with no request class breakdown", () => {
    // The single-request-class case: the edge's own headline IS the one track's
    // health, because there is nothing to average over.
    const tracks = getFlowTracks(
      {
        attemptedRps: 100,
        baseRps: 80,
        amplification: 1.25,
        timeoutRate: 0,
        holdsCallerPool: false,
        ...UNREAD,
        errorRate: 0.4,
      },
      WRITES,
    );

    expect(tracks).toEqual([
      { kind: "read", errorRate: 0.4, amplification: 1.25, attemptedRps: 100 },
    ]);
  });

  it("keeps one kind's losses off the other's track", () => {
    /*
     * The claim the whole change exists to make. Writes fail at 40%
     * and reads at nothing; the edge's blended headline would be 12%, which
     * describes neither.
     */
    const state = stateWith({
      default: { attemptedRps: 700, baseRps: 700 },
      writes: { attemptedRps: 300, baseRps: 300 },
    });
    const withLosses: EdgeState = {
      ...state,
      byRequestClass: {
        default: { attemptedRps: 700, baseRps: 700, timeoutRate: 0, ...NOTHING_FAILS },
        writes: {
          attemptedRps: 300,
          baseRps: 300,
          timeoutRate: 0,
          ...NOTHING_FAILS,
          errorRate: 0.4,
        },
      },
    };

    expect(trackFor(withLosses, "read")?.errorRate).toBe(0);
    expect(trackFor(withLosses, "write")?.errorRate).toBeCloseTo(0.4, 9);
  });

  it("weights within a kind rather than across all request classes", () => {
    // Two read request classes of unequal size: the read track's rate is theirs
    // alone, weighted by calls, and the write request class does not enter it.
    const state: EdgeState = {
      attemptedRps: 1000,
      baseRps: 1000,
      amplification: 1,
      timeoutRate: 0,
      holdsCallerPool: false,
      ...UNREAD,
      ...UNREAD,
      byRequestClass: {
        default: {
          attemptedRps: 750,
          baseRps: 750,
          timeoutRate: 0,
          ...NOTHING_FAILS,
          errorRate: 0.2,
        },
        analytics: {
          attemptedRps: 250,
          baseRps: 250,
          timeoutRate: 0,
          ...NOTHING_FAILS,
          errorRate: 0.6,
        },
        writes: {
          attemptedRps: 1000,
          baseRps: 1000,
          timeoutRate: 0,
          ...NOTHING_FAILS,
          errorRate: 1,
        },
      },
    };

    // (0.2·750 + 0.6·250) / 1000 = 0.3
    expect(trackFor(state, "read")?.errorRate).toBeCloseTo(0.3, 9);
  });

  it("amplifies per kind, from rates the breakdown already carried", () => {
    const state: EdgeState = {
      attemptedRps: 1400,
      baseRps: 1000,
      amplification: 1.4,
      timeoutRate: 0,
      holdsCallerPool: false,
      ...UNREAD,
      ...UNREAD,
      byRequestClass: {
        default: { attemptedRps: 500, baseRps: 500, timeoutRate: 0, ...NOTHING_FAILS },
        writes: { attemptedRps: 900, baseRps: 500, timeoutRate: 0, ...NOTHING_FAILS },
      },
    };

    expect(trackFor(state, "read")?.amplification).toBe(1);
    expect(trackFor(state, "write")?.amplification).toBeCloseTo(1.8, 9);
  });

  it("draws no track for a kind that is declared but not moving", () => {
    // What makes unticking `carries` visible: the track follows the rates, so
    // routing writes around a cache removes the write track.
    const state: EdgeState = {
      attemptedRps: 500,
      baseRps: 500,
      amplification: 1,
      timeoutRate: 0,
      holdsCallerPool: false,
      ...UNREAD,
      ...UNREAD,
      byRequestClass: {
        default: { attemptedRps: 500, baseRps: 500, timeoutRate: 0, ...NOTHING_FAILS },
        writes: { attemptedRps: 0, baseRps: 0, timeoutRate: 0, ...NOTHING_FAILS },
      },
    };

    expect(getFlowTracks(state, WRITES).map((track) => track.kind)).toEqual(["read"]);
  });

  it("puts reads first, so a write track is the one that appears", () => {
    const both = stateWith({
      default: { attemptedRps: 100, baseRps: 100 },
      writes: { attemptedRps: 100, baseRps: 100 },
    });

    expect(getFlowTracks(both, WRITES).map((track) => track.kind)).toEqual(["read", "write"]);
  });
});
