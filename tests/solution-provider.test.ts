import { describe, expect, it } from "vitest";

import { scenarioFor, workloadForSolve } from "@/components/canvas/solution-provider";
import { createScenarioSeedScene, SCENARIO_ENTRY_NODE_ID } from "@/engine/new-scene";
import { solve } from "@/engine/solver";
import { createDefaultWorkload } from "@/engine/workload";
import { loadComponentRegistry } from "@/lib/registry";

import type { Scene, WorkloadSpec } from "@/engine/schema";

const REGISTRY = loadComponentRegistry();

/**
 * The real corpus scenario rather than a hand-rolled fixture. `scenarioFor`
 * resolves through the module-level `CLIENT_SCENARIOS` singleton — the same
 * one every other consumer reads — so a locally-built `Scenario` with a
 * colliding id would never be what `workloadForSolve` actually returns; it
 * would be shadowed by this one. `registry-corpus.test.ts` already pins that
 * `feed.read-path` exists, so a missing corpus fails loudly there first.
 */
const scenario = () => {
  const found = scenarioFor("feed.read-path");
  if (!found) throw new Error("registry/scenarios/feed-read-path.yaml missing from the corpus");
  return found;
};

describe("scenarioFor", () => {
  it("resolves nothing for a scene naming no scenario", () => {
    expect(scenarioFor(undefined)).toBeUndefined();
  });

  it("resolves nothing for an id the registry has never heard of", () => {
    // A stale reference, not a crash — invariant 6.
    expect(scenarioFor("no-such-scenario")).toBeUndefined();
  });
});

describe("workloadForSolve", () => {
  const storeWorkload = createDefaultWorkload("some-node");

  // Whether that `undefined` came from an absent `scenarioId` or one naming
  // nothing the registry has is `scenarioFor`'s question, covered above —
  // this function only has one fact of its own to get right: absent scenario
  // in, store's own workload out.
  it("falls back to the store's workload when there is no scenario", () => {
    expect(workloadForSolve(undefined, storeWorkload)).toBe(storeWorkload);
  });

  it("uses the scenario's own workload when there is one", () => {
    expect(workloadForSolve(scenario(), storeWorkload)).toBe(scenario().workload);
  });
});

/**
 * The acceptance case Milestone 4 step 2 exists to pass: `solve()` on a
 * scenario-seeded scene uses the SCENARIO's workload, not whatever the store
 * happens to be carrying — and an ordinary edit (adding a node) still moves
 * the numbers the way it would on any other scene, because nothing about a
 * scenario-seeded scene is special to the solver itself.
 */
describe("solving a scenario-seeded scene", () => {
  const scene = createScenarioSeedScene(() => "scene-1", scenario());
  const decoyWorkload: WorkloadSpec = {
    rps: 999_999,
    classes: [
      {
        id: "decoy",
        label: "Decoy",
        source: SCENARIO_ENTRY_NODE_ID,
        rate: { share: 1 },
      },
    ],
  };

  it("uses the scenario's workload rather than the scene's own", () => {
    const workload = workloadForSolve(scenarioFor(scene.scenarioId), decoyWorkload);
    expect(workload).toBe(scenario().workload);

    const result = solve(
      { scene, workload, registryVersion: "test", trafficFactor: 1 },
      { components: REGISTRY },
    );

    // 95% of 2000, not 999,999 — the decoy never reaches solve().
    expect(result.nodes[SCENARIO_ENTRY_NODE_ID]?.offeredRps).toBeCloseTo(2000, 6);
  });

  it("still reflects an ordinary edit, the same as any other scene", () => {
    const grown: Scene = {
      ...scene,
      nodes: [...scene.nodes, { id: "extra", component: "storage.nosql", replicas: 2 }],
    };
    const workload = workloadForSolve(scenarioFor(grown.scenarioId), decoyWorkload);
    const result = solve(
      { scene: grown, workload, registryVersion: "test", trafficFactor: 1 },
      { components: REGISTRY },
    );

    expect(result.nodes.extra).toBeDefined();
  });
});
