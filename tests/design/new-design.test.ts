import {
  buildScenarioStarterDesign,
  buildSeedDesign,
  SCENARIO_ENTRY_NODE_ID,
} from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import type { Scenario } from "kzkt/scenario/scenario";

const SCENARIO: Scenario = {
  schema: "kzkt/scenario@1",
  id: "feed.read-path",
  title: "The feed, under load",
  difficulty: "easy",
  brief: "Exists only to test design seeding.",
  requirements: ["Nothing real"],
  workload: {
    rps: 2000,
    requestClasses: [
      {
        id: "read",
        label: "Reads",
        entryNodeId: SCENARIO_ENTRY_NODE_ID,
        kind: "read",
        traffic: { share: 0.95 },
      },
      {
        id: "write",
        label: "Writes",
        entryNodeId: SCENARIO_ENTRY_NODE_ID,
        kind: "write",
        traffic: { share: 0.05 },
      },
    ],
  },
  objectives: [{ metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" }],
};

describe("buildSeedDesign", () => {
  it("mints the entry node's id from the factory, and nothing else", () => {
    const design = buildSeedDesign(() => "node-id");

    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.id).toBe("node-id");
  });
});

describe("buildScenarioStarterDesign", () => {
  const design = buildScenarioStarterDesign(SCENARIO);

  /**
   * It takes no `idFactory` at all, which the type enforces — so what is worth
   * asserting is the consequence: the seed is a pure projection of the
   * scenario, and two calls agree. Before Phase 19 the document's own minted id
   * made every call different.
   */
  it("mints nothing, so seeding the same scenario twice agrees", () => {
    expect(buildScenarioStarterDesign(SCENARIO)).toEqual(design);
  });

  it("gives the entry node the fixed id every scenario's workload names", () => {
    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.id).toBe(SCENARIO_ENTRY_NODE_ID);
    expect(design.nodes[0]?.componentId).toBe("client");
  });

  it("points scenarioId at the scenario it was seeded from", () => {
    expect(design.scenarioId).toBe("feed.read-path");
  });

  it("titles the design from the scenario", () => {
    expect(design.title).toBe("The feed, under load");
  });
});
