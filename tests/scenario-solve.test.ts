import { describe, expect, it } from "vitest";

import { createScenarioSeedDesign, SCENARIO_ENTRY_NODE_ID } from "@/design/new-design";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";
import { gradeSlos } from "@/scenario/slo";
import { solve } from "@/simulation/solver";
import { segmentEntryRatesFrom } from "@/simulation/workload";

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
    const entries = segmentEntryRatesFrom(scenario.workload, 1);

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
    expect(segmentEntryRatesFrom(scenario.workload, 4).map((entry) => entry.rps)).toEqual([
      7600, 400,
    ]);
  });

  it("states objectives the solver can answer", () => {
    // Cost modelling shipped in Phase 5 — `ingest.write-path` carries a
    // `costMonthly` objective now — so this is no longer about whether the
    // metric is gradable at all. It is about THIS scenario: `feed.read-path`
    // seeds a lone client with no starter, so every provisioned cost unit is
    // whatever the user builds. A budget against zero would pass forever,
    // which is worse than not stating one.
    expect(scenario.slos.length).toBeGreaterThan(0);
    expect(scenario.slos.map((slo) => slo.metric)).not.toContain("costMonthly");
  });
});

/**
 * The two scenarios that hand over a system rather than an empty board.
 *
 * What is pinned here is the thing an exercise set has to get right and no
 * schema can check: that the starter is HEALTHY where its brief says it has
 * been fine, and gives way where its brief says it is about to. A scenario
 * failing its own SLOs at 1x is not hard, it is broken — and it reads as
 * authored either way, which is why the numbers are asserted rather than
 * eyeballed once.
 *
 * The figures come from solving these designs, not from picking round numbers
 * and hoping. `solve()` is pure, so they stay put until the components move.
 */

const solveStarter = (id: string, trafficFactor: number) => {
  const scenario = scenarioOrThrow(id);
  const design = createScenarioSeedDesign(() => "design-id", scenario);
  const result = solve(
    { design, workload: scenario.workload, registryVersion: "test", trafficFactor },
    { components: COMPONENTS },
  );

  return { scenario, design, result, slos: gradeSlos(scenario.slos, result.system) };
};

const statuses = (readings: ReturnType<typeof gradeSlos>) =>
  Object.fromEntries(readings.map((reading) => [reading.slo.metric, reading.status]));

/**
 * The split each scenario declares, resolved through the same helper the
 * traffic bar reads.
 *
 * Pinned per scenario rather than once, because the arithmetic is the point: a
 * share that stopped scaling, or a segment whose `source` drifted off the entry
 * node, produces a smaller number rather than an error. `feed.read-path` has
 * had this since Phase 4; the two that arrived with starters get it now.
 */
describe.each([
  { id: "ingest.write-path", rps: 5000, split: [4850, 150] },
  { id: "checkout.fan-out", rps: 1200, split: [780, 420] },
])("$id's declared load", ({ id, rps, split }) => {
  const scenario = scenarioOrThrow(id);

  it("enters at the node its starter actually contains", () => {
    const design = createScenarioSeedDesign(() => "design-id", scenario);
    const entries = segmentEntryRatesFrom(scenario.workload, 1);

    expect(entries.every((entry) => entry.source === SCENARIO_ENTRY_NODE_ID)).toBe(true);
    // The half a starter makes checkable: the id has to name a node that is
    // there. A source pointing at nothing injects nothing and reports a calm,
    // entirely wrong zero.
    expect(design.nodes.map((node) => node.id)).toContain(SCENARIO_ENTRY_NODE_ID);
  });

  it("splits its headline rate the way it declares", () => {
    expect(segmentEntryRatesFrom(scenario.workload, 1).map((entry) => entry.rps)).toEqual(split);
    expect(split.reduce((total, each) => total + each, 0)).toBe(rps);
  });

  it("scales with the slider and keeps the split", () => {
    expect(segmentEntryRatesFrom(scenario.workload, 4).map((entry) => entry.rps)).toEqual(
      split.map((each) => each * 4),
    );
  });
});

describe("the ingest scenario's starter", () => {
  it("hands over a system that is already running", () => {
    const { design } = solveStarter("ingest.write-path", 1);

    // Not the lone client the other branch produces. The edges matter as much
    // as the nodes: a starter whose chain did not connect would solve to zero
    // downstream and look like a design nobody had finished.
    expect(design.nodes.map((node) => node.id)).toEqual(["client", "ingest", "events"]);
    expect(design.edges).toHaveLength(2);
    expect(design.layout?.["ingest"]).toEqual({ x: 0, y: 0 });
  });

  it("holds at the load it was built for", () => {
    // "It has held for a year" — so it had better.
    const { result, slos } = solveStarter("ingest.write-path", 1);

    // `costMonthly` grades `not-modelled` here — `solveStarter` calls
    // `gradeSlos` with no rate, the same as a scenario log nobody has set a
    // rate on yet. See "grades its cost objective" below for the rated case.
    expect(statuses(slos)).toEqual({ p99: "pass", errorRate: "pass", costMonthly: "not-modelled" });
    expect(result.system.p99).toBeLessThan(150);
  });

  it("gives way on the wait first, and on errors much later", () => {
    // The question the brief asks out loud. Latency goes at 1.5x while errors
    // are still at the floor; errors follow at 4x. A scenario where both broke
    // together would have nothing to notice.
    expect(statuses(solveStarter("ingest.write-path", 1.5).slos)).toEqual({
      p99: "fail",
      errorRate: "pass",
      costMonthly: "not-modelled",
    });
    expect(statuses(solveStarter("ingest.write-path", 4).slos)).toEqual({
      p99: "fail",
      errorRate: "fail",
      costMonthly: "not-modelled",
    });
  });

  it("grades its cost objective once a rate is supplied, against the registry's own weights", () => {
    // 4 × app_server (1.0) + 1 × nosql (2.5) = 6.5 units — the same
    // registry weights `tests/solve.test.ts`'s "cost" suite pins. At $100 the
    // starter passes its own $1,000 budget; at $200 doubling the fleet in
    // place to chase the wait would not.
    const { result, scenario } = solveStarter("ingest.write-path", 1);

    expect(result.system.costUnits).toBeCloseTo(6.5, 6);
    expect(statuses(gradeSlos(scenario.slos, result.system, 100))).toMatchObject({
      costMonthly: "pass",
    });
    expect(statuses(gradeSlos(scenario.slos, result.system, 200))).toMatchObject({
      costMonthly: "fail",
    });
  });
});

describe("the checkout scenario's starter", () => {
  it("arrives with the retries already declared", () => {
    // The premise: somebody added retries after a bad week and it went quiet.
    // If the starter did not carry them the reader would have to invent the
    // mistake before they could find it.
    const { design } = solveStarter("checkout.fan-out", 1);
    const toRecords = design.edges.find((edge) => edge.to.node === "records");

    expect(toRecords?.retry).toEqual({ attempts: 3 });
    expect(toRecords?.timeoutMs).toBeUndefined();
    expect(toRecords?.fanout).toBe(3);
  });

  it("is quiet at four times its load, which is the trap", () => {
    expect(statuses(solveStarter("checkout.fan-out", 4).slos)).toEqual({
      p99: "pass",
      errorRate: "pass",
    });
  });

  it("comes apart at eight", () => {
    const { result, slos } = solveStarter("checkout.fan-out", 8);

    expect(statuses(slos)).toEqual({ p99: "fail", errorRate: "fail" });
    // Not a gentle slope — under half the errors would still be a passing
    // design at 4x. This is the cliff a retry storm puts in.
    expect(result.system.errorRate).toBeGreaterThan(0.5);
  });
});
