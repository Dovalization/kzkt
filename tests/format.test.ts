import { describe, expect, it } from "vitest";

import { formatUtilisation } from "@/engine/format";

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
