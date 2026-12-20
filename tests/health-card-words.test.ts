import { describe, expect, it } from "vitest";

import {
  formatAlreadyCaption,
  formatReachingTraffic,
  formatTakenCaption,
  formatTakenName,
  formatThenCaption,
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

describe("the If this dies caption", () => {
  it("leaves the count to the figure, so it is said once", () => {
    expect(formatTakenCaption(3)).toBe("go down with it");
    expect(formatTakenCaption(1)).toBe("goes down with it");
  });

  it("keeps the count in the name for a screen reader", () => {
    expect(formatTakenName(3)).toBe("If this dies, takes 3 with it");
  });
});
