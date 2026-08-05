import { describe, expect, it } from "vitest";

import { createScenarioSeedDesign, SCENARIO_ENTRY_NODE_ID } from "@/engine/new-design";
import { solve } from "@/engine/solver";
import { classEntryRates } from "@/engine/workload";
import { loadComponentRegistry, loadScenarioRegistry } from "@/lib/registry";

/**
 * The scenario, solved end to end, against numbers worked out by hand.
 *
 * Every other scenario test checks one link: the YAML parses, the seed design
 * has the right node, `autosaveSlot` namespaces it. This one runs the chain —
 * registry to seeded design to `solve()` — because each link can hold while the
 * chain does nothing, and the way that happens is silent. A workload whose
 * `source` names no node in the design injects no traffic at all, and the
 * solver reports a serene, entirely wrong zero.
 */

const COMPONENTS = loadComponentRegistry();

const scenarioOrThrow = (id: string) => {
  const scenario = loadScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

describe("solving the feed scenario", () => {
  const scenario = scenarioOrThrow("feed.read-path");
  const design = createScenarioSeedDesign(() => "design-id", scenario);

  it("injects the scenario's own load, not a default", () => {
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );

    // 2,000 rps declared, and the seed design is one client — so the whole of
    // it arrives and none of it is lost. A `source` that stopped matching the
    // entry node would read as 0 here rather than as an error anywhere.
    expect(result.system.totalRps).toBe(2000);
    expect(result.system.errorRate).toBe(0);
    expect(result.converged).toBe(true);
  });

  it("splits it 95/5, which is what the panel and the solver both read", () => {
    // The shares the YAML declares, resolved through the same helper the bar
    // uses. 0.95 x 2000 and 0.05 x 2000 — the arithmetic is the point.
    const entries = classEntryRates(scenario.workload, 1);

    expect(entries.map((entry) => [entry.kind, entry.rps])).toEqual([
      ["read", 1900],
      ["write", 100],
    ]);
    expect(entries.every((entry) => entry.source === SCENARIO_ENTRY_NODE_ID)).toBe(true);
  });

  it("scales with the slider and keeps the split", () => {
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 4 },
      { components: COMPONENTS },
    );

    expect(result.system.totalRps).toBe(8000);
    expect(classEntryRates(scenario.workload, 4).map((entry) => entry.rps)).toEqual([7600, 400]);
  });

  it("states objectives the solver can answer", () => {
    // `costMonthly` is the one metric `Slo` accepts and `solve()` does not
    // report, so a scenario using it would grade `not-modelled` forever. The
    // corpus should not ship one until cost modelling does.
    expect(scenario.slos.length).toBeGreaterThan(0);
    expect(scenario.slos.map((slo) => slo.metric)).not.toContain("costMonthly");
  });
});
