import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { buildDesignWithNodeDown, findBlastRadius } from "kzkt/simulation/blast-radius";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { answer } from "@/components/canvas/solve-protocol";

import type { SolveInput } from "kzkt/simulation/output";

const components = buildComponentRegistry();

const input = ((): SolveInput => {
  const scenario = buildScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the corpus should carry checkout.fan-out");
  return {
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
    registryVersion: "test",
    trafficFactor: 1,
  };
})();

const baseline = solve(input, { components });

describe("buildDesignWithNodeDown", () => {
  it("stops the whole fleet, the scaler too, and leaves every other node as it was", () => {
    const scaled = {
      ...input.design,
      nodes: input.design.nodes.map((node) =>
        node.id === "orders" ? { ...node, autoscale: { minReplicas: 2, maxReplicas: 8 } } : node,
      ),
    };

    const down = buildDesignWithNodeDown(scaled, "orders");
    const stopped = down.nodes.find((node) => node.id === "orders");

    expect(stopped?.replicas).toBe(0);
    expect(stopped && "autoscale" in stopped).toBe(false);
    down.nodes
      .filter((node) => node.id !== "orders")
      .forEach((node) => {
        expect(scaled.nodes).toContain(node);
      });
  });
});

describe("findBlastRadius", () => {
  it("is the solve with the node down, against the baseline", () => {
    const after = solve(
      { ...input, design: buildDesignWithNodeDown(input.design, "orders") },
      { components },
    );

    expect(findBlastRadius(input, "orders", baseline, components)).toEqual(
      compareSolves(baseline, after),
    );
  });

  it("takes the callers of a stopped node with it", () => {
    const comparison = findBlastRadius(input, "orders", baseline, components);

    expect(comparison.errorRate).toBeGreaterThan(0);
    expect(comparison.affected.some((impact) => impact.nodeId !== "orders")).toBe(true);
  });
});

describe("the impact question", () => {
  it("answers on the worker with what findBlastRadius gives on the main thread", () => {
    const reply = answer({ id: 7, kind: "impact", input, nodeId: "orders", baseline });

    expect(reply).toEqual({
      id: 7,
      kind: "impact",
      comparison: findBlastRadius(input, "orders", baseline, components),
    });
  });
});
