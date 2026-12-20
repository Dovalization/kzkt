import { describe, expect, it } from "vitest";

import { formatHeadroomRange } from "@/components/canvas/headroom-range-words";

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
      line: "Headroom …",
      reason: "Trying traffic up to 16×",
      band: { lowerFactor: 0, upperFactor: 16 },
    });
  });

  it("says above the highest factor that held, while nothing has failed", () => {
    expect(words(3, undefined)).toEqual({
      figure: "above 3×",
      line: "Headroom above 3×",
      reason: "Holds at 3×, still trying higher",
      band: { lowerFactor: 3, upperFactor: 16 },
    });
  });

  it("says between a held factor and a failed one", () => {
    expect(words(4, 6)).toEqual({
      figure: "between 4× and 6×",
      line: "Headroom between 4× and 6×",
      reason: "Holds at 4×, not at 6×",
      band: { lowerFactor: 4, upperFactor: 6 },
    });
  });

  it("gives the figure once the two are one step apart", () => {
    expect(words(5.25, 5.5)).toEqual({
      figure: "5.5×",
      line: "Headroom 5.5×",
      reason: "Holds at 5.25×, not at 5.5×",
      band: { lowerFactor: 5.25, upperFactor: 5.5 },
    });
  });

  it("says below a failed factor when nothing has held yet", () => {
    expect(words(0, 1)).toEqual({
      figure: "below 1×",
      line: "Headroom below 1×",
      reason: "Not at 1×, still trying lower",
      band: { lowerFactor: 0, upperFactor: 1 },
    });
  });

  it("says past the top once the top has held, before the run ends", () => {
    expect(words(16, undefined).figure).toBe("past 16×");
  });
});

describe("the words of a settled headroom", () => {
  it("is the first factor where it fails", () => {
    expect(words(4, 4.25, true)).toEqual({
      figure: "4.25×",
      line: "Headroom 4.25×",
      reason: undefined,
      band: undefined,
    });
  });

  it("is past the top when nothing fails", () => {
    expect(words(16, undefined, true).line).toBe("Headroom past 16×");
  });
});
