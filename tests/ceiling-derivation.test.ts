import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { benchWorkload, retriedTree, tree } from "./bench/designs";

import type { Design } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const components = { components: buildComponentRegistry() };
const TRAFFIC_FACTORS = [0.5, 1, 2, 4, 8, 16];

const scenarioDesigns = [...buildScenarioRegistry().values()].map((scenario) => ({
  name: scenario.id,
  design: buildScenarioStarterDesign(scenario),
  workload: scenario.workload,
}));
const benchDesigns = [51, 251].flatMap((nodeCount) => [
  { name: `tree ${nodeCount}`, design: tree(nodeCount), workload: benchWorkload },
  { name: `retried tree ${nodeCount}`, design: retriedTree(nodeCount), workload: benchWorkload },
]);

const solveAt = (design: Design, workload: WorkloadInput, trafficFactor: number): SolveResult =>
  solve({ design, workload, registryVersion: "test", trafficFactor }, components);

describe("the derivation of a pool ceiling", () => {
  const derivations = [...scenarioDesigns, ...benchDesigns].flatMap(({ name, design, workload }) =>
    TRAFFIC_FACTORS.flatMap((trafficFactor) =>
      Object.entries(solveAt(design, workload, trafficFactor).nodes).flatMap(([nodeId, node]) =>
        node.ceilingDerivation === undefined
          ? []
          : [{ where: `${name} at ${trafficFactor}×, ${nodeId}`, trace: node.ceilingDerivation }],
      ),
    ),
  );

  it("is found on the corpus and the bench trees", () => {
    expect(derivations.length).toBeGreaterThan(0);
  });

  it("splits the holding time into own work and call wait, and neither is negative", () => {
    derivations.forEach(({ where, trace }) => {
      const [threads, ownWork, callWait] = trace.terms;

      expect(threads?.label, where).toBe("threads");
      expect(ownWork?.label, where).toBe("ownWork");
      expect(callWait?.label, where).toBe("callWait");
      expect(ownWork?.value, where).toBeGreaterThanOrEqual(0);
      expect(callWait?.value, where).toBeGreaterThanOrEqual(0);
    });
  });

  it("gives the solved ceiling back from its terms where a pool wait shows", () => {
    derivations
      .filter(({ trace }) => trace.terms.length === 4)
      .forEach(({ where, trace }) => {
        const [threads = 0, ownWork = 0, callWait = 0, poolWait = 0] = trace.terms.map(
          (term) => term.value,
        );
        const rebuilt = (threads / (ownWork + callWait + poolWait)) * 1000;

        expect(Math.abs(rebuilt / trace.result - 1), where).toBeLessThan(1e-6);
      });
  });

  // The equation leaves out a pool wait below 1/1000 of the holding time, so the terms give
  // the ceiling to that share. A ceiling on a callee's step divides by a wait the settled
  // walk does not see, and its terms gave a rate 5 to 10% low before they came from that wait.
  it("gives the solved ceiling back from its terms where no pool wait shows", () => {
    derivations
      .filter(({ trace }) => trace.terms.length === 3)
      .forEach(({ where, trace }) => {
        const [threads = 0, ownWork = 0, callWait = 0] = trace.terms.map((term) => term.value);
        const rebuilt = (threads / (ownWork + callWait)) * 1000;

        expect(Math.abs(rebuilt / trace.result - 1), where).toBeLessThan(1e-3);
      });
  });
});
