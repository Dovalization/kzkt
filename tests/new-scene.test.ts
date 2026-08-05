import { describe, expect, it } from "vitest";

import {
  createScenarioSeedScene,
  createSeedScene,
  SCENARIO_ENTRY_NODE_ID,
} from "@/engine/new-scene";

import type { Scenario } from "@/engine/schema";

const SCENARIO: Scenario = {
  schema: "sdc/scenario@1",
  id: "feed.read-path",
  title: "The feed, under load",
  difficulty: "easy",
  brief: "Exists only to test scene seeding.",
  requirements: ["Nothing real"],
  workload: {
    rps: 2000,
    classes: [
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

describe("createSeedScene", () => {
  it("mints the entry node's id from the same factory as the scene's own", () => {
    const ids = ["scene-id", "node-id"];
    const scene = createSeedScene(() => ids.shift() ?? "unreachable");

    expect(scene.id).toBe("scene-id");
    expect(scene.nodes[0]?.id).toBe("node-id");
  });
});

describe("createScenarioSeedScene", () => {
  const scene = createScenarioSeedScene(() => "minted-scene-id", SCENARIO);

  it("mints only the scene's own id, not the entry node's", () => {
    expect(scene.id).toBe("minted-scene-id");
  });

  it("gives the entry node the fixed id every scenario's workload names", () => {
    expect(scene.nodes).toHaveLength(1);
    expect(scene.nodes[0]?.id).toBe(SCENARIO_ENTRY_NODE_ID);
    expect(scene.nodes[0]?.component).toBe("traffic.client");
  });

  it("points scenarioId at the scenario it was seeded from", () => {
    expect(scene.scenarioId).toBe("feed.read-path");
  });

  it("titles the scene from the scenario", () => {
    expect(scene.title).toBe("The feed, under load");
  });
});
