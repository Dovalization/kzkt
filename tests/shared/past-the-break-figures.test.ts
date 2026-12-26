import {
  formatErrorRateOf,
  formatLatencyOf,
  formatPastBreakErrorRate,
  formatPastBreakLatency,
  formatPastBreakRps,
  formatRpsOf,
} from "kzkt/simulation/figure-format";
import { describe, expect, it } from "vitest";

import {
  ABOUT_THE_SAME,
  describeErrorRateChange,
  describeP99Change,
  toSpokenFigure,
} from "@/shared/lib/format";

const PAST = { isPastBreak: true } as const;
const RATE_PAST = { isRatePastBreak: true } as const;
const EXACT = {};

describe("a figure past the break", () => {
  it.each([
    [792, "≈800ms"],
    [513, "≈500ms"],
    [1400, "≈1.4s"],
    [1960, "≈2s"],
    [140, "≈140ms"],
    [246, "≈250ms"],
  ])("prints a latency of %f ms as %s", (ms, printed) => {
    expect(formatPastBreakLatency(ms)).toBe(printed);
  });

  it.each([
    [0.201, "≈20%"],
    [0.14, "≈14%"],
    [0.73, "≈75%"],
    [0.95, "≈95%"],
    [0.012, "≈1.2%"],
  ])("prints an error share of %f as %s", (share, printed) => {
    expect(formatPastBreakErrorRate(share)).toBe(printed);
  });

  it("prints no errors and only errors as they are, because each is a verdict", () => {
    expect(formatPastBreakErrorRate(0)).toBe("0.0%");
    expect(formatPastBreakErrorRate(1)).toBe("100%");
  });

  it.each([
    [6200, "≈6k"],
    [1430, "≈1.4k"],
    [213, "≈200"],
    [4.2, "≈4"],
  ])("prints a rate of %f rps as %s, with no tenth it does not have", (rps, printed) => {
    expect(formatPastBreakRps(rps)).toBe(printed);
  });

  it("rounds only the figures that the solve marks", () => {
    expect(formatLatencyOf(PAST, 792)).toBe("≈800ms");
    expect(formatLatencyOf(EXACT, 792)).toBe("792ms");
    expect(formatErrorRateOf(PAST, 0.201)).toBe("≈20%");
    expect(formatErrorRateOf(EXACT, 0.201)).toBe("20%");
    expect(formatRpsOf(RATE_PAST, 6200)).toBe("≈6k");
    expect(formatRpsOf(PAST, 6200)).toBe("6.2k");
  });

  it("is about the figure to a screen reader, which does not hear the sign", () => {
    expect(toSpokenFigure("≈800ms")).toBe("about 800ms");
    expect(toSpokenFigure("800ms")).toBe("800ms");
  });
});

describe("a change of a figure past the break", () => {
  it("is about the same where the two round to one figure, never better or worse", () => {
    const p99 = describeP99Change({ p99Ms: 792, ...PAST }, { p99Ms: 810, ...PAST });
    const errors = describeErrorRateChange(
      { errorRate: 0.201, ...PAST },
      { errorRate: 0.214, ...PAST },
    );

    expect(p99).toEqual({ shownDelta: 0, text: ABOUT_THE_SAME });
    expect(errors).toEqual({ shownDelta: 0, text: ABOUT_THE_SAME });
  });

  it("is between the rounded figures where they differ, and says so", () => {
    expect(describeP99Change({ p99Ms: 792 }, { p99Ms: 1400, ...PAST })).toEqual({
      shownDelta: 600,
      text: "≈+600 ms",
    });
    expect(describeErrorRateChange({ errorRate: 0.3, ...PAST }, { errorRate: 0.201 })).toEqual({
      shownDelta: -10,
      text: "≈−10.0%",
    });
  });

  it("is exact where neither side is past the break", () => {
    expect(describeP99Change({ p99Ms: 100 }, { p99Ms: 112 })).toEqual({
      shownDelta: 12,
      text: "+12 ms",
    });
  });
});
