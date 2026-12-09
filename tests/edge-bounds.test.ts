import { EDGE_BOUNDS, withinBounds } from "kzkt/design/edge-bounds";
import { describe, expect, it } from "vitest";

describe("withinBounds", () => {
  it("holds attempts to a whole number from 1 to 50", () => {
    expect(withinBounds(1e18, EDGE_BOUNDS.attempts)).toBe(50);
    expect(withinBounds(-1, EDGE_BOUNDS.attempts)).toBe(1);
    expect(withinBounds(0, EDGE_BOUNDS.attempts)).toBe(1);
    expect(withinBounds(2.5, EDGE_BOUNDS.attempts)).toBe(3);
    expect(withinBounds(3, EDGE_BOUNDS.attempts)).toBe(3);
  });

  it("holds a fan-out from 0 to a million, and keeps a fraction", () => {
    expect(withinBounds(1e18, EDGE_BOUNDS.fanout)).toBe(1_000_000);
    expect(withinBounds(-1, EDGE_BOUNDS.fanout)).toBe(0);
    expect(withinBounds(0.01, EDGE_BOUNDS.fanout)).toBe(0.01);
    expect(withinBounds(150, EDGE_BOUNDS.fanout)).toBe(150);
  });

  it("gives nothing for a value that is not a number", () => {
    expect(withinBounds(Number.NaN, EDGE_BOUNDS.fanout)).toBeUndefined();
    expect(withinBounds(Number.POSITIVE_INFINITY, EDGE_BOUNDS.attempts)).toBeUndefined();
  });
});
