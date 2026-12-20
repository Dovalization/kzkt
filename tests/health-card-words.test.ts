import { describe, expect, it } from "vitest";

import {
  describeImpactOutcome,
  formatAlreadyCaption,
  formatReachingTraffic,
  formatTakenCaption,
  formatTakenName,
} from "@/components/canvas/inspector/health-card-words";

import type { NodeImpact } from "kzkt/simulation/solve-diff";

/** The words of the health card (ADR-052), each one as the product owner approved it. */

describe("the Headroom captions", () => {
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

describe("a row of the If this dies panel", () => {
  const goesDown: NodeImpact = {
    nodeId: "orders",
    status: { from: "healthy", to: "down" },
    errorRate: 1,
    after: { status: "down", errorRate: 1 },
  };

  it("says the status a node ends in, and the error rate it ends at", () => {
    expect(describeImpactOutcome("Orders", goesDown)).toEqual({
      status: "down",
      fromStatus: undefined,
      errors: "100% errors",
      name: "Orders: Healthy to Down, +100.0% errors",
    });
  });

  it("keeps the status before only when the node was not healthy", () => {
    const fromQueueing: NodeImpact = { ...goesDown, status: { from: "queueing", to: "down" } };

    expect(describeImpactOutcome("Orders", fromQueueing).fromStatus).toBe("queueing");
  });

  it("gives the end status of a caller that keeps its status and loses its requests", () => {
    const caller: NodeImpact = {
      nodeId: "api",
      errorRate: 0.95,
      after: { status: "healthy", errorRate: 0.97 },
    };

    expect(describeImpactOutcome("Checkout API", caller)).toEqual({
      status: "healthy",
      fromStatus: undefined,
      errors: "97% errors",
      name: "Checkout API: +95.0% errors",
    });
  });

  it("gives the status a node ends in when that status did not move", () => {
    const stillShedding: NodeImpact = {
      nodeId: "search",
      errorRate: 0.2,
      after: { status: "shedding", errorRate: 0.25 },
    };

    expect(describeImpactOutcome("Search", stillShedding).status).toBe("shedding");
  });

  it("shows no error rate when the errors fell, and keeps the fall in the name", () => {
    const quieter: NodeImpact = {
      nodeId: "worker",
      status: { from: "healthy", to: "idle" },
      errorRate: -0.001,
      after: { status: "idle", errorRate: 0 },
    };
    const outcome = describeImpactOutcome("Worker", quieter);

    expect(outcome.errors).toBeUndefined();
    expect(outcome.name).toBe("Worker: Healthy to No traffic, −0.1% errors");
  });
});
