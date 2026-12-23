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
  latencyP99Ms: 88.228,
  ...over,
});

describe("compareObserved", () => {
  it("gives the difference of each figure, as a fraction of the observed figure", () => {
    const rows = compareObserved({ rps: 8.75, latencyP50Ms: 12.5, latencyP99Ms: 95.9 }, board());

    expect(rows.rps).toEqual({ kind: "difference", fraction: 0 });
    expect(rows.latencyP50Ms).toEqual({ kind: "difference", fraction: expect.closeTo(0.05, 5) });
    expect(rows.latencyP99Ms).toEqual({ kind: "difference", fraction: expect.closeTo(-0.08, 5) });
  });

  it("gives no row for a figure that nobody observed", () => {
    expect(compareObserved({ rps: 8.75 }, board())).toEqual({
      rps: { kind: "difference", fraction: 0 },
    });
    expect(compareObserved({}, board())).toEqual({});
  });

  it("gives the factor of the two rates, and no latency difference, when the rates differ", () => {
    const rows = compareObserved({ rps: 8.75, latencyP99Ms: 95.9 }, board({ offeredRps: 35 }));

    expect(rows.rps).toEqual({ kind: "difference", fraction: 3 });
    expect(rows.latencyP99Ms).toEqual({ kind: "otherRate", factor: 4 });
  });

  it("takes two rates within 5% as the same load", () => {
    const near = compareObserved(
      { rps: 100, latencyP99Ms: 50 },
      board({ offeredRps: 104.9, latencyP99Ms: 55 }),
    );
    const far = compareObserved(
      { rps: 100, latencyP99Ms: 50 },
      board({ offeredRps: 105.1, latencyP99Ms: 55 }),
    );

    expect(near.latencyP99Ms).toEqual({ kind: "difference", fraction: expect.closeTo(0.1, 5) });
    expect(far.latencyP99Ms).toEqual({ kind: "otherRate", factor: expect.closeTo(1.051, 5) });
  });

  it("gives no latency difference when nobody observed a rate", () => {
    const rows = compareObserved({ latencyP50Ms: 12.5, latencyP99Ms: 95.9 }, board());

    expect(rows).toEqual({ latencyP50Ms: { kind: "noRate" }, latencyP99Ms: { kind: "noRate" } });
  });

  it("takes an observed rate of zero as no rate", () => {
    const rows = compareObserved({ rps: 0, latencyP99Ms: 95.9 }, board());

    expect(rows.rps).toEqual({ kind: "noRate" });
    expect(rows.latencyP99Ms).toEqual({ kind: "noRate" });
  });

  it("gives no difference against an observed latency of zero", () => {
    expect(compareObserved({ rps: 8.75, latencyP50Ms: 0 }, board()).latencyP50Ms).toEqual({
      kind: "noRate",
    });
  });

  it("holds back the p50 difference when fewer than 5 requests are behind it (T3)", () => {
    const rows = compareObserved({ rps: 8.75, latencyP50Ms: 5.3, requestCount: 4 }, board());

    expect(rows.latencyP50Ms).toEqual({ kind: "tooFewRequests", requestCount: 4 });
  });

  it("holds back the p50 difference when the board's p50 is inside the interval", () => {
    const inside = compareObserved(
      {
        rps: 8.75,
        latencyP50Ms: 12.5,
        latencyP50LowMs: 10,
        latencyP50HighMs: 14,
        requestCount: 18,
      },
      board(),
    );
    const outside = compareObserved(
      {
        rps: 8.75,
        latencyP50Ms: 12.5,
        latencyP50LowMs: 11,
        latencyP50HighMs: 13,
        requestCount: 18,
      },
      board(),
    );

    expect(inside.latencyP50Ms).toEqual({ kind: "insideInterval" });
    expect(outside.latencyP50Ms).toEqual({ kind: "difference", fraction: expect.closeTo(0.05, 5) });
  });

  it("gives a typed p50, with no count, its difference as before", () => {
    expect(compareObserved({ rps: 8.75, latencyP50Ms: 12.5 }, board()).latencyP50Ms).toEqual({
      kind: "difference",
      fraction: expect.closeTo(0.05, 5),
    });
  });

  it("gives the factor of the rates first, because a latency at another load is not comparable", () => {
    const rows = compareObserved(
      { rps: 8.75, latencyP50Ms: 5.3, requestCount: 4 },
      board({ offeredRps: 35 }),
    );

    expect(rows.latencyP50Ms).toEqual({ kind: "otherRate", factor: 4 });
  });
});
