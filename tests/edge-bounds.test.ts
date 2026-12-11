import { clampToBounds, EDGE_BOUNDS } from "kzkt/design/edge-bounds";
import { describe, expect, it } from "vitest";

describe("withinBounds", () => {
  it("holds attempts to a whole number from 1 to 50", () => {
    expect(clampToBounds(1e18, EDGE_BOUNDS.attempts)).toBe(50);
    expect(clampToBounds(-1, EDGE_BOUNDS.attempts)).toBe(1);
    expect(clampToBounds(0, EDGE_BOUNDS.attempts)).toBe(1);
    expect(clampToBounds(2.5, EDGE_BOUNDS.attempts)).toBe(3);
    expect(clampToBounds(3, EDGE_BOUNDS.attempts)).toBe(3);
  });

  it("holds a fan-out from 0 to a million, and keeps a fraction", () => {
    expect(clampToBounds(1e18, EDGE_BOUNDS.fanout)).toBe(1_000_000);
    expect(clampToBounds(-1, EDGE_BOUNDS.fanout)).toBe(0);
    expect(clampToBounds(0.01, EDGE_BOUNDS.fanout)).toBe(0.01);
    expect(clampToBounds(150, EDGE_BOUNDS.fanout)).toBe(150);
  });

  it("gives nothing for a value that is not a number", () => {
    expect(clampToBounds(Number.NaN, EDGE_BOUNDS.fanout)).toBeUndefined();
    expect(clampToBounds(Number.POSITIVE_INFINITY, EDGE_BOUNDS.attempts)).toBeUndefined();
  });
});
