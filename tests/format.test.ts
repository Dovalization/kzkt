import { describe, expect, it } from "vitest";

import { formatRps, formatUtilisation } from "@/engine/format";

/**
 * The board, the inspector and the traffic sweep all print this number, so it
 * has one implementation and one suite. What is under test is mostly the
 * boundary: an unbounded utilisation reads as a crash rather than as a figure,
 * and it overflows a node face 168 world units wide.
 */
describe("formatUtilisation", () => {
  it("prints ordinary saturation in full", () => {
    // The numbers the tool exists to show. None of these get truncated.
    expect(formatUtilisation(0)).toBe("0%");
    expect(formatUtilisation(0.67)).toBe("67%");
    expect(formatUtilisation(1)).toBe("100%");
    expect(formatUtilisation(3.2)).toBe("320%");
  });

  it("prints up to the bound exactly, and past it as a bound", () => {
    expect(formatUtilisation(9.99)).toBe("999%");
    expect(formatUtilisation(10)).toBe(">999%");
  });

  it("refuses to print a runaway in digits", () => {
    // What a cycle with no ceiling anywhere reaches by the solver's iteration
    // cap. `Math.round(4.1e18 * 100)` is twenty-one digits, which overflows the
    // node face and claims a precision an unsettled solve does not have.
    expect(formatUtilisation(4.1e18)).toBe(">999%");
  });

  it("survives a non-finite ratio", () => {
    // `NaN%` on a node face reads as a crash. Enormous is the honest reading of
    // an overflowed ratio, and it is what the bound already says.
    expect(formatUtilisation(Number.POSITIVE_INFINITY)).toBe(">999%");
    expect(formatUtilisation(Number.NaN)).toBe(">999%");
  });
});

describe("formatRps", () => {
  it("keeps the traffic bar's rule, which is now everyone's", () => {
    // These four were the bar's behaviour before it was shared, and they are
    // the contract: one decimal below ten of a unit, none above.
    expect(formatRps(500)).toBe("500");
    expect(formatRps(2000)).toBe("2.0k");
    expect(formatRps(9999)).toBe("10.0k");
    expect(formatRps(24000)).toBe("24k");
  });

  it("carries on into millions", () => {
    expect(formatRps(2_400_000)).toBe("2.4M");
    expect(formatRps(24_000_000)).toBe("24M");
  });

  it("bounds a rate no system has", () => {
    // A billion requests per second is not a design, it is a cycle that has
    // not settled — and the inspector was printing `2.4595658764946067e+22`.
    expect(formatRps(1e9)).toBe(">999M");
    expect(formatRps(2.4e22)).toBe(">999M");
    expect(formatRps(Number.POSITIVE_INFINITY)).toBe(">999M");
    expect(formatRps(Number.NaN)).toBe(">999M");
  });

  it("survives a negative, for the deltas that pass a magnitude through it", () => {
    expect(formatRps(-2000)).toBe("-2.0k");
  });
});
