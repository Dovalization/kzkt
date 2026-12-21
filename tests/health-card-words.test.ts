import { describe, expect, it } from "vitest";

import {
  describeImpactOutcome,
  formatHeadroomCause,
  formatHeadroomFooter,
  formatPastCeilingFooter,
  formatTakenCaption,
  formatTakenHeading,
  formatTakenName,
} from "@/components/canvas/inspector/health-card-words";

import type { NodeImpact } from "kzkt/simulation/solve-diff";

/** The words of the health card (ADR-052), each one as the product owner approved it. */

describe("the Headroom captions", () => {
  it("name the limit a node reaches, cause first", () => {
    expect(formatHeadroomCause("queueing")).toBe("concurrency limit reached");
    expect(formatHeadroomCause("limited")).toBe("rate limit reached");
    expect(formatHeadroomCause("saturated")).toBe("capacity reached");
    expect(formatHeadroomCause("shedding")).toBe("shed threshold reached");
    expect(formatHeadroomCause("down")).toBe("no replicas running");
  });

  it("name no limit for a node that still copes", () => {
    expect(formatHeadroomCause("healthy")).toBeUndefined();
    expect(formatHeadroomCause("idle")).toBeUndefined();
  });
});

describe("the Headroom panel footer", () => {
  const pointAt = (status: "queueing" | "limited" | "shedding" | "saturated") => ({
    nodeId: "orders",
    atTrafficFactor: 4.25,
    status,
    utilisation: 0.43,
    offeredRps: 2300,
  });

  it("says why, when the limit is reached before utilisation runs out", () => {
    expect(formatHeadroomFooter(pointAt("queueing"))).toBe(
      "The concurrency limit is reached first, at 43% utilisation.",
    );
    expect(formatHeadroomFooter(pointAt("limited"))).toBe(
      "The rate limit is reached first, at 43% utilisation.",
    );
  });

  it("says nothing when the utilisation is the limit", () => {
    expect(formatHeadroomFooter(pointAt("shedding"))).toBeUndefined();
    expect(formatHeadroomFooter(pointAt("saturated"))).toBeUndefined();
  });

  it("says how far the ladder went past its top rung", () => {
    expect(formatPastCeilingFooter(16)).toBe("Tested up to 16× with no failures.");
  });
});

describe("the If this dies panel heading", () => {
  it("counts nodes, and the verb agrees with the count", () => {
    expect(formatTakenHeading(1)).toEqual({ counted: "node", verb: "goes down" });
    expect(formatTakenHeading(5)).toEqual({ counted: "nodes", verb: "go down" });
  });
});

describe("the If this dies caption", () => {
  it("leaves the count to the figure, so it is said once", () => {
    expect(formatTakenCaption(3)).toBe("nodes go down with it");
    expect(formatTakenCaption(1)).toBe("node goes down with it");
  });

  it("keeps the count in the name for a screen reader", () => {
    expect(formatTakenName(3)).toBe("If this dies, 3 nodes go down with it");
    expect(formatTakenName(1)).toBe("If this dies, 1 node goes down with it");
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
