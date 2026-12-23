import { buildScenarioStarterDesign, SCENARIO_ENTRY_NODE_ID } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { scenarioById, workloadForSolve } from "@/components/canvas/solution-provider";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const REGISTRY = buildComponentRegistry();
const SCENARIOS = buildScenarioRegistry();

/**
 * The real corpus scenario rather than a hand-rolled fixture. `scenarioById`
 * takes the corpus registry every other consumer is handed, so a
 * locally-built `Scenario` with a
 * colliding id would never be what `workloadForSolve` actually returns; it
 * would be shadowed by this one. `registry-corpus.test.ts` already fixes that
 * `feed.read-path` exists, so a missing corpus fails loudly there first.
 */
const scenario = () => {
  const found = scenarioById(SCENARIOS, "feed.read-path");
  if (!found) throw new Error("registry/scenarios/feed-read-path.yaml missing from the corpus");
  return found;
};

describe("scenarioById", () => {
  it("resolves nothing for a design naming no scenario", () => {
    expect(scenarioById(SCENARIOS, undefined)).toBeUndefined();
  });

  it("resolves nothing for an id the registry has never heard of", () => {
    // A stale reference, not a crash — invariant 6.
    expect(scenarioById(SCENARIOS, "no-such-scenario")).toBeUndefined();
  });
});

describe("workloadForSolve", () => {
  const storeWorkload = buildDefaultWorkload("some-node");

  // Whether that `undefined` came from an absent `scenarioId` or one naming
  // nothing the registry has is `scenarioById`'s question, covered above —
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
 * scenario-seeded design uses the SCENARIO's workload, not whatever the store
 * happens to be carrying — and an ordinary edit (adding a node) still moves
 * the numbers the way it would on any other design, because nothing about a
 * scenario-seeded design is special to the solver itself.
 */
describe("solving a scenario-seeded design", () => {
  const design = buildScenarioStarterDesign(scenario());
  const decoyWorkload: WorkloadInput = {
    rps: 999_999,
    requestClasses: [
      {
        id: "decoy",
        label: "Decoy",
        entryNodeId: SCENARIO_ENTRY_NODE_ID,
        traffic: { share: 1 },
      },
    ],
  };

  it("uses the scenario's workload rather than the design's own", () => {
    const workload = workloadForSolve(scenarioById(SCENARIOS, design.scenarioId), decoyWorkload);
    expect(workload).toBe(scenario().workload);

    const result = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: REGISTRY },
    );

    // 4,000 from the scenario, not 999,999 — the decoy never reaches solve().
    expect(result.nodes[SCENARIO_ENTRY_NODE_ID]?.offeredRps).toBeCloseTo(4000, 6);
  });

  it("still reflects an ordinary edit, the same as any other design", () => {
    const grown: Design = {
      ...design,
      nodes: [...design.nodes, { id: "extra", componentId: "nosql-store", replicas: 2 }],
    };
    const workload = workloadForSolve(scenarioById(SCENARIOS, grown.scenarioId), decoyWorkload);
    const result = solve(
      { design: grown, workload, registryVersion: "test", trafficFactor: 1 },
      { components: REGISTRY },
    );

    expect(result.nodes.extra).toBeDefined();
  });
});
