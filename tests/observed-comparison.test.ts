import { compareObserved } from "kzkt/simulation/observed";
import { describe, expect, it } from "vitest";

/**
 * A figure of the board beside a figure of production (A59).
 *
 * A latency depends on the load. So the two latencies are comparable only
 * where the board carries the rate that production carried, and the rate is on
 * each node for that reason.
 */

const board = (over: Partial<Parameters<typeof compareObserved>[1]> = {}) => ({
  offeredRps: 8.75,
  latencyP50Ms: 13.125,
  latencyMs: 88.228,
  ...over,
});

describe("compareObserved", () => {
  it("gives the difference of each figure, as a fraction of the observed figure", () => {
    const rows = compareObserved({ rps: 8.75, p50Ms: 12.5, p99Ms: 95.9 }, board());

    expect(rows.rps).toEqual({ kind: "difference", fraction: 0 });
    expect(rows.p50Ms).toEqual({ kind: "difference", fraction: expect.closeTo(0.05, 5) });
    expect(rows.p99Ms).toEqual({ kind: "difference", fraction: expect.closeTo(-0.08, 5) });
  });

  it("gives no row for a figure that nobody observed", () => {
    expect(compareObserved({ rps: 8.75 }, board())).toEqual({
      rps: { kind: "difference", fraction: 0 },
    });
    expect(compareObserved({}, board())).toEqual({});
  });

  it("gives the factor of the two rates, and no latency difference, when the rates differ", () => {
    const rows = compareObserved({ rps: 8.75, p99Ms: 95.9 }, board({ offeredRps: 35 }));

    expect(rows.rps).toEqual({ kind: "difference", fraction: 3 });
    expect(rows.p99Ms).toEqual({ kind: "otherRate", factor: 4 });
  });

  it("takes two rates within 5% as the same load", () => {
    const near = compareObserved(
      { rps: 100, p99Ms: 50 },
      board({ offeredRps: 104.9, latencyMs: 55 }),
    );
    const far = compareObserved(
      { rps: 100, p99Ms: 50 },
      board({ offeredRps: 105.1, latencyMs: 55 }),
    );

    expect(near.p99Ms).toEqual({ kind: "difference", fraction: expect.closeTo(0.1, 5) });
    expect(far.p99Ms).toEqual({ kind: "otherRate", factor: expect.closeTo(1.051, 5) });
  });

  it("gives no latency difference when nobody observed a rate", () => {
    const rows = compareObserved({ p50Ms: 12.5, p99Ms: 95.9 }, board());

    expect(rows).toEqual({ p50Ms: { kind: "noRate" }, p99Ms: { kind: "noRate" } });
  });

  it("takes an observed rate of zero as no rate", () => {
    const rows = compareObserved({ rps: 0, p99Ms: 95.9 }, board());

    expect(rows.rps).toEqual({ kind: "noRate" });
    expect(rows.p99Ms).toEqual({ kind: "noRate" });
  });

  it("gives no difference against an observed latency of zero", () => {
    expect(compareObserved({ rps: 8.75, p50Ms: 0 }, board()).p50Ms).toEqual({ kind: "noRate" });
  });
});
