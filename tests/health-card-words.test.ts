import { describe, expect, it } from "vitest";

import {
  formatAlreadyCaption,
  formatReachingTraffic,
  formatTakenCaption,
  formatTakenName,
  formatThenCaption,
  hasNoFinishedRung,
  toCellRangeCaption,
  toCellRangeFigure,
} from "@/components/canvas/inspector/health-card-words";

/** The words of the health card (ADR-052), each one as the product owner approved it. */

describe("the Headroom captions", () => {
  it("say what the node does at the figure", () => {
    expect(formatThenCaption("shedding")).toBe("then starts shedding");
    expect(formatThenCaption("queueing")).toBe("then exhausts its thread pool");
  });

  it("say what a node that fails today already does", () => {
    expect(formatAlreadyCaption("shedding")).toBe("already shedding");
    expect(formatAlreadyCaption("saturated")).toBe("already saturated");
  });

  it("say a pool is already exhausted, rather than repeat the status word", () => {
    expect(formatAlreadyCaption("queueing")).toBe("pool already exhausted");
  });

  it("say the traffic that reaches the node at its figure", () => {
    const point = {
      nodeId: "orders",
      atTrafficFactor: 4.25,
      status: "queueing" as const,
      utilisation: 0.43,
      offeredRps: 2300,
    };

    expect(formatReachingTraffic(point)).toBe("2.3k rps reach it at 4.25×");
  });
});

describe("the figure of a running ladder in a cell", () => {
  it("writes an open range short", () => {
    expect(toCellRangeFigure({ lowerFactor: 4, upperFactor: 6 }, "between 4× and 6×")).toBe("4–6×");
  });

  it("keeps a range one step wide, and the ends of a run, as they are", () => {
    expect(toCellRangeFigure({ lowerFactor: 4, upperFactor: 4.25 }, "4.25×")).toBe("4.25×");
    expect(toCellRangeFigure({ lowerFactor: 2, upperFactor: undefined }, "above 2×")).toBe(
      "above 2×",
    );
    expect(toCellRangeFigure({ lowerFactor: 0, upperFactor: 4 }, "below 4×")).toBe("below 4×");
  });

  it("captions what the finished rungs prove, without the words of a run still going", () => {
    expect(toCellRangeCaption({ lowerFactor: 2, upperFactor: undefined })).toBe("Holds at 2×");
    expect(toCellRangeCaption({ lowerFactor: 0, upperFactor: 4 })).toBe("Not at 4×");
    expect(toCellRangeCaption({ lowerFactor: 4, upperFactor: 6 })).toBe("Holds at 4×, not at 6×");
    expect(toCellRangeCaption({ lowerFactor: 0, upperFactor: undefined })).toBeUndefined();
  });

  it("knows a run with no finished rung", () => {
    expect(hasNoFinishedRung({ lowerFactor: 0, upperFactor: undefined })).toBe(true);
    expect(hasNoFinishedRung({ lowerFactor: 1, upperFactor: undefined })).toBe(false);
  });
});

describe("the If this dies caption", () => {
  it("leaves the count to the figure, so it is said once", () => {
    expect(formatTakenCaption(3)).toBe("go down with it");
    expect(formatTakenCaption(1)).toBe("goes down with it");
  });

  it("keeps the count in the name for a screen reader", () => {
    expect(formatTakenName(3)).toBe("If this dies, takes 3 with it");
  });
});
