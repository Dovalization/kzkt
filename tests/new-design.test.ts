import { describe, expect, it } from "vitest";

import {
  createScenarioSeedDesign,
  createSeedDesign,
  SCENARIO_ENTRY_NODE_ID,
} from "@/design/new-design";

import type { Scenario } from "@/scenario/scenario";

const SCENARIO: Scenario = {
  schema: "sdc/scenario@1",
  id: "feed.read-path",
  title: "The feed, under load",
  difficulty: "easy",
  brief: "Exists only to test design seeding.",
  requirements: ["Nothing real"],
  workload: {
    rps: 2000,
    segments: [
      {
        id: "read",
        label: "Reads",
        source: SCENARIO_ENTRY_NODE_ID,
        kind: "read",
        rate: { share: 0.95 },
      },
      {
        id: "write",
        label: "Writes",
        source: SCENARIO_ENTRY_NODE_ID,
        kind: "write",
        rate: { share: 0.05 },
      },
    ],
  },
  slos: [{ metric: "p99", op: "<=", value: 200, unit: "ms" }],
};

describe("createSeedDesign", () => {
  it("mints the entry node's id from the same factory as the design's own", () => {
    const ids = ["design-id", "node-id"];
    const design = createSeedDesign(() => ids.shift() ?? "unreachable");

    expect(design.id).toBe("design-id");
    expect(design.nodes[0]?.id).toBe("node-id");
  });
});

describe("createScenarioSeedDesign", () => {
  const design = createScenarioSeedDesign(() => "minted-design-id", SCENARIO);

  it("mints only the design's own id, not the entry node's", () => {
    expect(design.id).toBe("minted-design-id");
  });

  it("gives the entry node the fixed id every scenario's workload names", () => {
    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.id).toBe(SCENARIO_ENTRY_NODE_ID);
    expect(design.nodes[0]?.component).toBe("traffic.client");
  });

  it("points scenarioId at the scenario it was seeded from", () => {
    expect(design.scenarioId).toBe("feed.read-path");
  });

  it("titles the design from the scenario", () => {
    expect(design.title).toBe("The feed, under load");
  });
});
