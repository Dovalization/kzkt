import { describe, expect, it } from "vitest";

import {
  failsAtBaseTraffic,
  formatAtMostBase,
  formatHeadroomRange,
} from "@/components/canvas/headroom-range-words";

const CEILING_FACTOR = 16;

const words = (lowerFactor: number, upperFactor: number | undefined, isSettled = false) =>
  formatHeadroomRange({
    range: { lowerFactor, upperFactor },
    isSettled,
    ceilingFactor: CEILING_FACTOR,
  });

describe("the words of a headroom range while a run narrows it", () => {
  it("claims nothing before a solve is done, and covers the whole track", () => {
    expect(words(0, undefined)).toEqual({
      figure: "…",
      spokenFigure: "…",
      line: "Headroom …",
      reason: "Trying traffic up to 16×",
      band: { lowerFactor: 0, upperFactor: 16 },
    });
  });

  it("says above the highest factor that held, while nothing has failed", () => {
    expect(words(3, undefined)).toEqual({
      figure: "above 3×",
      spokenFigure: "above 3×",
      line: "Headroom above 3×",
      reason: "Holds at 3×, still trying higher",
      band: { lowerFactor: 3, upperFactor: 16 },
    });
  });

  it("says between a held factor and a failed one", () => {
    expect(words(4, 6)).toEqual({
      figure: "between 4× and 6×",
      spokenFigure: "between 4× and 6×",
      line: "Headroom between 4× and 6×",
      reason: "Holds at 4×, not at 6×",
      band: { lowerFactor: 4, upperFactor: 6 },
    });
  });

  it("gives the figure once the two are one step apart", () => {
    expect(words(5.25, 5.5)).toEqual({
      figure: "5.5×",
      spokenFigure: "5.5×",
      line: "Headroom 5.5×",
      reason: "Holds at 5.25×, not at 5.5×",
      band: { lowerFactor: 5.25, upperFactor: 5.5 },
    });
  });

  it("says below a failed factor when nothing has held yet", () => {
    expect(words(0, 1)).toEqual({
      figure: "below 1×",
      spokenFigure: "below 1×",
      line: "Headroom below 1×",
      reason: "Not at 1×, still trying lower",
      band: { lowerFactor: 0, upperFactor: 1 },
    });
  });

  it("says at least the top once the top has held, before the run ends", () => {
    expect(words(16, undefined).figure).toBe("≥16×");
  });
});

describe("the words of a settled headroom", () => {
  it("is the first factor where it fails", () => {
    expect(words(4, 4.25, true)).toEqual({
      figure: "4.25×",
      spokenFigure: "4.25×",
      line: "Headroom 4.25×",
      reason: undefined,
      band: undefined,
    });
  });

  it("is at least the top when nothing fails, and says the sign in words", () => {
    expect(words(16, undefined, true)).toMatchObject({
      figure: "≥16×",
      spokenFigure: "at least 16×",
      line: "Headroom at least 16×",
    });
  });

  it("speaks a figure with no sign as it shows it", () => {
    expect(words(4, 4.25, true).spokenFigure).toBe("4.25×");
  });
});

describe("the words of a node that gives way at today's traffic", () => {
  it("say at most today's factor, and say the sign in words", () => {
    expect(formatAtMostBase(1)).toEqual({ figure: "≤1×", spokenFigure: "at most 1×" });
  });
});

describe("whether the failure is already here", () => {
  it("is when the ladder fails at today's traffic", () => {
    expect(failsAtBaseTraffic({ lowerFactor: 0, upperFactor: 1 })).toBe(true);
  });

  it("is not when the ladder fails at a higher traffic, or holds to the top", () => {
    expect(failsAtBaseTraffic({ lowerFactor: 2, upperFactor: 2.5 })).toBe(false);
    expect(failsAtBaseTraffic({ lowerFactor: 16, upperFactor: undefined })).toBe(false);
  });
});
