import { clamp } from "kzkt/clamp";
import { describe, expect, it } from "vitest";

describe("clamp", () => {
  it("returns a value inside the range unchanged", () => {
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });

  it("holds a value below the range to the minimum and one above it to the maximum", () => {
    expect(clamp(-3, 0, 1)).toBe(0);
    expect(clamp(7, 0, 1)).toBe(1);
  });

  it("includes both bounds", () => {
    expect(clamp(0, 0, 1)).toBe(0);
    expect(clamp(1, 0, 1)).toBe(1);
  });
});
