import { describe, expect, it } from "vitest";

import { findTakenWithIt } from "@/components/canvas/inspector/blast-radius";

import type { SolveComparison } from "kzkt/simulation/solve-diff";

/** The nodes a stop takes with it, which the If it goes down cell counts and its panel lists. */

const comparisonWith = (errorRates: Record<string, number>): SolveComparison => ({
  p99Ms: 0,
  errorRate: 0.5,
  availability: -0.5,
  totalRps: 0,
  before: { p99Ms: 120, errorRate: 0 },
  after: { p99Ms: 120, errorRate: 0.5 },
  affected: Object.entries(errorRates).map(([nodeId, errorRate]) => ({
    nodeId,
    errorRate,
    after: { status: "healthy", errorRate },
  })),
  appeared: [],
  disappeared: [],
});

describe("the nodes a stop takes with it", () => {
  it("lists the worst first, and never the node that died", () => {
    const comparison = comparisonWith({ edge: 0.2, orders: 1, client: 0.9, history: 0.5 });

    expect(findTakenWithIt(comparison, "orders").map((impact) => impact.nodeId)).toEqual([
      "client",
      "history",
      "edge",
    ]);
  });
});
