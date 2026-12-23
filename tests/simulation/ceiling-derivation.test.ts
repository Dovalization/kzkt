import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { benchWorkload, retriedTree, tree } from "../bench/designs";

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

describe("a pool just below a step of its scaler", () => {
  // Ingest adds its 12th replica at 3.85×. Below that its pool holds it, and a caller's trial
  // that asks a rate a little higher must not lend it the replica it does not have yet.
  const ingestStarter = scenarioDesigns.find(({ name }) => name === "ingest.write-path");
  if (!ingestStarter) throw new Error("no ingest.write-path starter");
  const ingestAt = (trafficFactor: number) => {
    const result = solveAt(ingestStarter.design, ingestStarter.workload, trafficFactor);
    const ingest = result.nodes["ingest"];
    if (!ingest) throw new Error("no ingest node");
    return { result, ingest };
  };

  it("is held at its pool ceiling up to the step", () => {
    const below = ingestAt(3.846);
    const inMargin = ingestAt(3.849);

    expect(inMargin.ingest.replicas).toBe(below.ingest.replicas);
    expect(inMargin.ingest.ceilingDerivation?.result).toBeCloseTo(inMargin.ingest.throughputRps, 6);
    expect(inMargin.result.system.p50).toBeCloseTo(below.result.system.p50, 6);
  });
});

describe("a pool whose callers share a node that sheds at its capacity", () => {
  // In the feed fixture, Timeline cache sheds at its capacity, and the rates it serves under its
  // callers and in the round have the same total and a different mix of request classes. The
  // mix sets the load on Posts, and so whether Publish API is held at its step there.
  const document = parseDesignText(
    readFileSync(
      path.join(import.meta.dirname, "..", "fixtures", "complex", "feed.design.yaml"),
      "utf8",
    ),
  ).document;
  const feed = fromDesignDocument(document);
  const feedWorkload = toWorkload(document);
  if (!feedWorkload) throw new Error("the feed fixture declares no workload");

  it.each([15.65, 15.7, 15.85])("holds Publish API at its pool ceiling at %s×", (trafficFactor) => {
    const publish = solveAt(feed, feedWorkload, trafficFactor).nodes["publish"];

    expect(publish?.ceilingDerivation?.result).toBeCloseTo(publish?.throughputRps ?? Number.NaN, 6);
  });
});
