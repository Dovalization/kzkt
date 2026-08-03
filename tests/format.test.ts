import { describe, expect, it } from "vitest";

import {
  capitaliseLabel,
  ERROR_FLOOR,
  formatHeadroom,
  formatLatency,
  formatRps,
  formatUtilisation,
  isFailing,
} from "@/engine/format";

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

/**
 * Six surfaces print a latency and every one of them used to round it: the
 * board kept a tenth and the inspector beside it did not, so a face reading
 * `74.8ms` sat next to a panel reading `75 ms`. That is the discrepancy this
 * module exists to stop — the suite is here so the next surface reaches for the
 * function rather than for `Math.round`.
 */
describe("formatLatency", () => {
  it("keeps a tenth below a hundred, where the tenth is the signal", () => {
    // The counterfactual case: stopping a store takes its caller from ~80ms to
    // 74.8ms while it starts failing everything. Rounded, both read as 80/75
    // and the gap that explains it is a whole millisecond of nothing.
    expect(formatLatency(74.8)).toBe("74.8ms");
    expect(formatLatency(0.5)).toBe("0.5ms");
    expect(formatLatency(99.94)).toBe("99.9ms");
  });

  it("drops it at a hundred and above, where nobody can act on it", () => {
    expect(formatLatency(100)).toBe("100ms");
    expect(formatLatency(250.4)).toBe("250ms");
  });

  it("survives a magnitude passed through it by a delta row", () => {
    // `design-diff` prints its own sign and hands over `Math.abs(value)`. A
    // half-millisecond move used to inflate to `+1ms`, which overstated a
    // change the diff had already decided was barely material.
    expect(formatLatency(Math.abs(-0.6))).toBe("0.6ms");
  });
});

describe("isFailing", () => {
  it("is the floor, inclusive — the badge and the caption ask the same question", () => {
    expect(isFailing({ errorRate: ERROR_FLOOR })).toBe(true);
    expect(isFailing({ errorRate: ERROR_FLOOR - 1e-9 })).toBe(false);
  });

  it("ignores the baseline every healthy component carries", () => {
    // `baseErrorRate` is nonzero by design, so a surface reacting to anything
    // above zero glows forever.
    expect(isFailing({ errorRate: 0.001 })).toBe(false);
  });
});

describe("headroom", () => {
  it("answers how much more, where utilisation answers how full", () => {
    // The inversion is the point. 11% full and ×9.1 headroom are the same fact, and
    // only one of them ranks nodes by which breaks first without arithmetic.
    expect(formatHeadroom(0.11, true)).toBe("×9.1");
    expect(formatHeadroom(0.5, true)).toBe("×2.0");
  });

  it("drops the decimal above ten, where it stops being worth reading", () => {
    // ×9.1 against ×9.2 is a real difference; ×47 against ×47.3 is noise on a figure
    // meant to be compared at a glance.
    expect(formatHeadroom(0.021, true)).toBe("×48");
    expect(formatHeadroom(0.1, true)).toBe("×10");
  });

  it("keeps one wording past capacity rather than a phrase per side", () => {
    // ×0.8 is true in the same sense: the node can serve eight tenths of what it is
    // handed. A second wording at the boundary would put a step change in a figure
    // people compare across nodes.
    expect(formatHeadroom(1.25, true)).toBe("×0.8");
    expect(formatHeadroom(1, true)).toBe("×1.0");
  });

  it("says nothing for a node with no ceiling, because ×∞ is a claim", () => {
    expect(formatHeadroom(0, false)).toBeUndefined();
    expect(formatHeadroom(0.5, false)).toBeUndefined();
    // An idle node with a ceiling has no multiple either — dividing by zero load.
    expect(formatHeadroom(0, true)).toBeUndefined();
  });
});

describe("label capitalisation", () => {
  it("is sentence case, not title case", () => {
    // These are labels beside a figure, not headings, so only the first letter moves.
    expect(capitaliseLabel("hit rate")).toBe("Hit rate");
    expect(capitaliseLabel("no traffic")).toBe("No traffic");
    expect(capitaliseLabel("replicas")).toBe("Replicas");
    expect(capitaliseLabel("p99")).toBe("P99");
  });

  it("leaves an already-capitalised or empty label alone", () => {
    // Empty is real: a body row with nothing in it is blanked rather than removed, so this
    // runs on "" every frame for every unused row on the board.
    expect(capitaliseLabel("Errors")).toBe("Errors");
    expect(capitaliseLabel("")).toBe("");
  });
});
