import { buildScenarioStarterDesign, SCENARIO_ENTRY_NODE_ID } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { gradeObjectives } from "kzkt/scenario/objective";
import { isConverged } from "kzkt/simulation/output";
import { solve } from "kzkt/simulation/solver";
import { interpolateP95 } from "kzkt/simulation/solver/lognormal";
import { TRAFFIC_LADDER, TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import { toRequestClassEntryRates } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

/**
 * The scenario, solved end to end, against numbers worked out by hand.
 *
 * Every other scenario test checks one link: the YAML parses, the seed design
 * has the right node. This one runs the chain —
 * registry to seeded design to `solve()` — because each link can hold while the
 * chain does nothing, and the way that happens is silent. A workload whose
 * `entryNodeId` names no node in the design injects no traffic at all, and the
 * solver reports a serene, entirely wrong zero.
 */

const COMPONENTS = buildComponentRegistry();

const scenarioOrThrow = (id: string) => {
  const scenario = buildScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

describe("solving the feed scenario", () => {
  const scenario = scenarioOrThrow("feed.read-path");
  const design = buildScenarioStarterDesign(scenario);

  it("injects the scenario's own load, not a default", () => {
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );

    // 4,000 rps declared, and all of it arrives. A `source` that stopped
    // matching the starter's entry node would read as 0 here rather than as an
    // error anywhere.
    expect(result.system.totalRps).toBe(4000);
    // The base-rate floor of the components on the path, not a design fault:
    // nothing is over capacity at 1x. It was exactly zero while this scenario
    // seeded a lone client, which had no path to have a floor.
    expect(result.system.errorRate).toBeCloseTo(0.000472, 6);
    expect(isConverged(result)).toBe(true);
  });

  it("fits the headline p95 per request class rather than across them", () => {
    /*
     * This scenario's two request classes do not agree on which is slowest, and the
     * headline takes each quantile's own maximum — so `system.p50` came from
     * one of them and `system.p99` from the other, and one log-normal fitted
     * across that pair described neither population: 55.7ms between a 17ms
     * median and a 91ms tail that no traffic actually walks. Each pair is read
     * at 95 where it was walked now, and the maximum comes after.
     * scope-simulation-audit P4
     */
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );

    expect(result.system.p95).toBeCloseTo(46.7083714117, 9);
    // The guard, and the reason this is asserted as a comparison rather than
    // only as a literal: the day the corpus stops splitting the two quantiles
    // across request classes, these two agree and this test would pass without
    // exercising anything.
    expect(result.system.p95).toBeLessThan(
      interpolateP95(result.system.p50, result.system.p99) - 1e-9,
    );
  });

  it("splits it 95/5, which is what the panel and the solver both read", () => {
    // The shares the YAML declares, resolved through the same helper the bar
    // uses. 0.95 x 4000 and 0.05 x 4000 — the arithmetic is the point.
    const entries = toRequestClassEntryRates(scenario.workload, 1);

    expect(entries.map((entry) => [entry.kind, entry.rps])).toEqual([
      ["read", 3800],
      ["write", 200],
    ]);
    expect(entries.every((entry) => entry.source === SCENARIO_ENTRY_NODE_ID)).toBe(true);
  });

  it("scales with the slider and keeps the split", () => {
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 4 },
      { components: COMPONENTS },
    );

    expect(result.system.totalRps).toBe(16000);
    expect(toRequestClassEntryRates(scenario.workload, 4).map((entry) => entry.rps)).toEqual([
      15200, 800,
    ]);
  });

  it("holds to four times its load, and gives way at eight", () => {
    // What the scenario claims, as a curve rather than a sentence. The hot
    // shard is what fills: `posts` is the only node past capacity at 8x while
    // everything around it is under 60%, which is the whole of
    // `datastore.hot-shard`'s argument.
    const at = (trafficFactor: number) =>
      statuses(
        gradeObjectives(
          scenario.objectives,
          solve(
            { design, workload: scenario.workload, registryVersion: "test", trafficFactor },
            { components: COMPONENTS },
          ).system,
        ),
      );

    expect(at(4)).toEqual({ latencyP99Ms: "pass", errorRate: "pass" });
    expect(at(8)).toEqual({ latencyP99Ms: "fail", errorRate: "fail" });
  });
});

/**
 * The two scenarios that hand over a system rather than an empty board.
 *
 * What is fixed here is the thing an exercise set has to get right and no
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
  const design = buildScenarioStarterDesign(scenario);
  const result = solve(
    { design, workload: scenario.workload, registryVersion: "test", trafficFactor },
    { components: COMPONENTS },
  );

  return {
    scenario,
    design,
    result,
    readings: gradeObjectives(scenario.objectives, result.system),
  };
};

const statuses = (readings: ReturnType<typeof gradeObjectives>) =>
  Object.fromEntries(readings.map((reading) => [reading.objective.metric, reading.status]));

/**
 * The split each scenario declares, resolved through the same helper the
 * traffic bar reads.
 *
 * Fixed per scenario rather than once, because the arithmetic is the point: a
 * share that stopped scaling, or a request class whose `source` drifted off the entry
 * node, produces a smaller number rather than an error. `feed.read-path` has
 * had this since Phase 4; the two that arrived with starters get it now.
 */
describe.each([
  { id: "ingest.write-path", rps: 6000, split: [5820, 180] },
  { id: "checkout.fan-out", rps: 1200, split: [420, 780] },
  { id: "feed.read-path", rps: 4000, split: [3800, 200] },
  { id: "timeline.fan-out", rps: 8000, split: [7920, 80] },
  { id: "region.split", rps: 6000, split: [5700, 300] },
])("$id's declared load", ({ id, rps, split }) => {
  const scenario = scenarioOrThrow(id);

  it("enters at the node its starter actually contains", () => {
    const design = buildScenarioStarterDesign(scenario);
    const entries = toRequestClassEntryRates(scenario.workload, 1);

    expect(entries.every((entry) => entry.source === SCENARIO_ENTRY_NODE_ID)).toBe(true);
    // The half a starter makes checkable: the id has to name a node that is
    // there. A source pointing at nothing injects nothing and reports a calm,
    // entirely wrong zero.
    expect(design.nodes.map((node) => node.id)).toContain(SCENARIO_ENTRY_NODE_ID);
  });

  it("splits its headline rate the way it declares", () => {
    expect(toRequestClassEntryRates(scenario.workload, 1).map((entry) => entry.rps)).toEqual(split);
    expect(split.reduce((total, each) => total + each, 0)).toBe(rps);
  });

  it("scales with the slider and keeps the split", () => {
    expect(toRequestClassEntryRates(scenario.workload, 4).map((entry) => entry.rps)).toEqual(
      split.map((each) => each * 4),
    );
  });
});

describe("the scenario that starts from nothing", () => {
  const scenario = scenarioOrThrow("collab.live-room");

  it("opens on the entry node alone", () => {
    const design = buildScenarioStarterDesign(scenario);

    expect(design.nodes.map((node) => node.id)).toEqual([SCENARIO_ENTRY_NODE_ID]);
    expect(design.edges).toEqual([]);
    // Invariant 5, and the golden corpus asserts the file half of it: no
    // starter means no hints, and no hints means no `layout` key at all.
    expect(design.layout).toBeUndefined();
  });

  it("states no cost objective, because there is nothing provisioned to grade", () => {
    // `feed.read-path` carried this argument until it gained a starter. It is
    // about a starterless scenario rather than about a particular one: every
    // provisioned cost unit is whatever the user builds, so a budget against
    // zero passes forever, which is worse than not stating one.
    expect(scenario.objectives.length).toBeGreaterThan(0);
    expect(scenario.objectives.map((objective) => objective.metric)).not.toContain(
      "costUsdPerMonth",
    );
  });
});

describe("the ingest scenario's starter", () => {
  it("hands over a system that is already running", () => {
    const { design } = solveStarter("ingest.write-path", 1);

    // Not the lone client the other branch produces. The edges matter as much
    // as the nodes: a starter whose chain did not connect would solve to zero
    // downstream and look like a design nobody had finished.
    expect(design.nodes.map((node) => node.id)).toEqual([
      "client",
      "gateway",
      "ingest",
      "events",
      "firehose",
      "rollups",
      "alerts",
    ]);
    expect(design.edges).toHaveLength(6);
    expect(design.layout?.["ingest"]).toEqual({ x: 0, y: 0 });
  });

  it("holds at the load it was built for", () => {
    // "It has held for a year" — so it had better.
    const { result, readings } = solveStarter("ingest.write-path", 1);

    // `costMonthly` grades `not-modelled` here — `solveStarter` calls
    // `gradeObjectives` with no rate, the same as a scenario log nobody has set a
    // rate on yet. See "grades its cost objective" below for the rated case.
    expect(statuses(readings)).toEqual({
      latencyP99Ms: "pass",
      errorRate: "pass",
      costUsdPerMonth: "not-modelled",
    });
    expect(result.system.p99).toBeLessThan(140);
  });

  it("gives way on the errors, while the wait says nothing", () => {
    /*
     * The brief asks which gives way first and the answer inverted when the
     * solver stopped assuming one server. It used to be the wait — p99 failing
     * at 1.5x while errors sat on the floor — and that climb was the M/M/1
     * factor charging a 36-way store single-server queueing.
     *
     * What a wide store actually does is hold flat and then refuse, so at the
     * doubling the brief warns about the wait has moved by LESS THAN TWO
     * MILLISECONDS, 83.0 to 84.4, while seven percent of the fleet's events
     * stop arriving.
     * A user watching the clock sees nothing. The 140ms budget staying green
     * through the failure is the point of it rather than a slack threshold —
     * an objective that passes while the system breaks is doing work.
     * scope-simulation-audit
     */
    const doubling = solveStarter("ingest.write-path", 2);

    expect(statuses(doubling.readings)).toEqual({
      latencyP99Ms: "pass",
      errorRate: "fail",
      costUsdPerMonth: "not-modelled",
    });
    expect(doubling.result.system.p99).toBeCloseTo(84.4, 1);
    expect(doubling.result.system.errorRate).toBeCloseTo(0.0707, 3);
    // Held flat on the way there rather than climbing to it.
    expect(solveStarter("ingest.write-path", 1.5).result.system.p99).toBeCloseTo(83.0, 1);
  });

  it("is repaired by the store the brief does not mention, inside the budget", () => {
    /*
     * The answer, and the two it beats. `events` at x2 takes the doubling with
     * the store at 48% for $1,920 — inside the $2,000 ceiling, and the
     * single-instance finding clears with it. At x3 the latency is identical
     * and the bill is $2,170 before the fleet has grown at all, which is what
     * makes "enough" different from "more".
     *
     * The brief's own plan — take the write off the device's clock — is the
     * third, and it passes every objective at every rung while dropping every
     * event the store refuses. `tests/rule-corpus.test.ts` owns that case
     * through `async.silent-loss`; what is asserted here is that the SLOs alone
     * cannot tell the user which of the two is honest.
     */
    const scenario = scenarioOrThrow("ingest.write-path");
    const design = buildScenarioStarterDesign(scenario);
    const withStore = (replicas: number) => ({
      ...design,
      nodes: design.nodes.map((node) => (node.id === "events" ? { ...node, replicas } : node)),
    });
    const at = (replicas: number) =>
      solve(
        {
          design: withStore(replicas),
          workload: scenario.workload,
          registryVersion: "test",
          trafficFactor: 2,
        },
        { components: COMPONENTS },
      );

    expect(statuses(gradeObjectives(scenario.objectives, at(2).system, 100))).toEqual({
      latencyP99Ms: "pass",
      errorRate: "pass",
      costUsdPerMonth: "pass",
    });
    expect(statuses(gradeObjectives(scenario.objectives, at(3).system, 100))).toMatchObject({
      costUsdPerMonth: "fail",
    });
  });

  it("grades its cost objective once a rate is supplied, against the registry's own weights", () => {
    // 2 × api_gateway (0.5) + 6 × app_server (1.0) + 1 × nosql (2.5)
    // + 2 × stream (1.2) + 4 × worker (1.2) = 16.7 units — the same registry
    // weights `tests/solve.test.ts`'s "cost" suite fixes. At $100 the starter
    // passes its own $2,000 budget; at $200 it does not, which is the doubling
    // the SLO exists to make visible.
    const { result, scenario } = solveStarter("ingest.write-path", 1);

    expect(result.system.costUnits).toBeCloseTo(16.7, 6);
    expect(statuses(gradeObjectives(scenario.objectives, result.system, 100))).toMatchObject({
      costUsdPerMonth: "pass",
    });
    expect(statuses(gradeObjectives(scenario.objectives, result.system, 200))).toMatchObject({
      costUsdPerMonth: "fail",
    });
  });
});

describe("the checkout scenario's starter", () => {
  it("arrives with the retries already declared", () => {
    // The premise: somebody added retries after a bad week and it went quiet.
    // If the starter did not carry them the user would have to invent the
    // mistake before they could find it.
    const { design } = solveStarter("checkout.fan-out", 1);
    const toRecords = design.edges.find((edge) => edge.to.nodeId === "records");

    expect(toRecords?.retry).toEqual({ attempts: 3 });
    expect(toRecords?.timeoutMs).toBeUndefined();
    expect(toRecords?.fanout).toBe(3);
  });

  it("is quiet at four times its load, which is the trap", () => {
    expect(statuses(solveStarter("checkout.fan-out", 4).readings)).toEqual({
      latencyP99Ms: "pass",
      errorRate: "pass",
    });
  });

  it("comes apart at six, where the ledger runs out of primary", () => {
    /*
     * The cliff is between 4x and 4.5x. `ledger` is an unsharded relational
     * store on two replicas: one primary takes every write, each landing on
     * both copies and taking twice as long as a read, so at 4x it sits at
     * 89.9% — a tenth of a point under its shed threshold — and at 4.5x it
     * serves 2,020 a second of 3,622 and refuses the rest, which the declared
     * retries turn into more load. It used to report 122% utilisation while
     * serving every request. scope-simulation-audit N1,
     * scope-corpus-retune.
     *
     * This is the rung the write charge moved, and nothing fixed it — the
     * suite was green through the move before this test existed.
     */
    const { result, readings } = solveStarter("checkout.fan-out", 6);
    const ledger = result.nodes.ledger;

    expect(statuses(readings)).toEqual({ latencyP99Ms: "fail", errorRate: "fail" });
    expect(ledger?.throughputRps).toBeLessThan(ledger?.offeredRps ?? 0);
    expect(result.system.errorRate).toBeGreaterThan(0.15);
  });

  it("comes apart at eight", () => {
    const { result, readings } = solveStarter("checkout.fan-out", 8);

    expect(statuses(readings)).toEqual({ latencyP99Ms: "fail", errorRate: "fail" });
    // Not a gentle slope — under half the errors would still be a passing
    // design at 4x. This is the cliff a retry storm puts in.
    expect(result.system.errorRate).toBeGreaterThan(0.5);
  });

  it("names the ledger as the call its full pool waits on", () => {
    // Both calls of `orders` hold its pool at 12x: `orders-history` at p99
    // only, `orders-ledger` at p50 and p99. The ledger holds the most threads.
    // `orders-history` comes first in the file, and it was the name the card
    // and the pool-wait row gave.
    const { result } = solveStarter("checkout.fan-out", 12);
    const orders = result.nodes.orders;
    const poolWait = orders?.ceilingDerivation?.terms.find((term) => term.label === "poolWait");

    expect(orders?.status).toBe("queueing");
    expect(result.edges["orders-history"]?.holdsCallerPool).toBe(true);
    expect(orders?.waitedOnEdgeId).toBe("orders-ledger");
    expect(poolWait?.fromEdge).toBe("orders-ledger");
  });
});

describe("the timeline scenario's starter", () => {
  /*
   * The one scenario in the corpus whose failure the objectives cannot see, and
   * the assertions are that gap rather than any single figure.
   *
   * Every other starter announces itself — `checkout` fails both objectives
   * together, `ingest` fails its error budget at 2x. Here the delivery fleet is
   * over its ceiling from 2x and both objectives report met until 3x, so a
   * user watching the header has a full octave of a system that is fine and
   * is not.
   */
  it("arrives with the fan-out already declared, and nothing wrong yet", () => {
    // The premise has to be in the starter: a user cannot notice a consumer
    // falling behind if they had to build the consumer first.
    const { design, result, readings } = solveStarter("timeline.fan-out", 1);
    const toFanout = design.edges.find((edge) => edge.id === "api-fanout");

    expect(toFanout?.fanout).toBe(150);
    expect(toFanout?.mode).toBe("async");
    expect(statuses(readings)).toEqual({ latencyP99Ms: "pass", errorRate: "pass" });
    expect(result.nodes.delivery?.status).toBe("healthy");
  });

  it("loses its delivery fleet at two, while both objectives still report met", () => {
    /*
     * The scenario. `delivery` is offered exactly twice what it can serve, so
     * it sheds — and the posts are 1% of the traffic behind an async edge, so
     * neither the tail nor the error rate moves enough to notice.
     */
    const { result, readings } = solveStarter("timeline.fan-out", 2);
    const delivery = result.nodes.delivery;

    expect(delivery?.throughputRps).toBeLessThan(delivery?.offeredRps ?? 0);
    expect(statuses(readings)).toEqual({ latencyP99Ms: "pass", errorRate: "pass" });
    // Eight milliseconds and four hundredths of a percent from rest, which is
    // the whole of what the header has to say about a fleet that is gone.
    expect(result.system.p99).toBeLessThan(120);
    expect(result.system.errorRate).toBeLessThan(0.001);
  });

  it("still reports met at 2.75x, which is the trap stated as a number", () => {
    const { result, readings } = solveStarter("timeline.fan-out", 2.75);

    expect(statuses(readings)).toEqual({ latencyP99Ms: "pass", errorRate: "pass" });
    expect(result.nodes.delivery?.status).toBe("saturated");
  });

  it("fails at three, on the tier that is not the problem", () => {
    // What a header-watching user eventually sees is the API tier, which is a
    // second problem arriving later. Diagnosing that one never finds this one.
    const { result, readings } = solveStarter("timeline.fan-out", 3);

    expect(statuses(readings)).toEqual({ latencyP99Ms: "fail", errorRate: "fail" });
    expect(result.nodes.api?.status).not.toBe("healthy");
  });
});

describe("the region scenario's starter", () => {
  /*
   * The corpus's first design that declares where its services SIT, and the
   * first that does not meet its objectives at rest.
   *
   * Being over at rest is the premise rather than an accident: the brief says
   * the p99 has been over since the compute moved, so a starter that met its
   * budget would contradict its own fiction — which is the actual objection
   * Phase 4.5 raised against `ingest`'s first draft.
   */
  it("declares two trust zones, and the crossing is one edge", () => {
    const { design } = solveStarter("region.split", 1);
    const zones = design.groups?.filter((group) => group.tags.includes("trust-zone")) ?? [];
    const crossing = design.edges.find((edge) => edge.id === "api-ledger");

    expect(zones).toHaveLength(2);
    expect(crossing?.networkMs).toBe(70);
    expect(crossing?.mode).toBe("sync");
  });

  it("is over its budget at rest, and traffic is not why", () => {
    // A hop is a constant on the latency. The p99 is the same at 1x and at 2x,
    // so a user who reaches for the traffic slider learns that this one is not
    // about load.
    const rest = solveStarter("region.split", 1);
    const busy = solveStarter("region.split", 2);

    expect(statuses(rest.readings)).toEqual({ latencyP99Ms: "fail", errorRate: "pass" });
    expect(busy.result.system.p99).toBeCloseTo(rest.result.system.p99, 0);
  });

  it("runs out of threads at 3x, because each call holds one for the hop", () => {
    const scenario = scenarioOrThrow("region.split");
    const design = buildScenarioStarterDesign(scenario);
    const inOneRegion = {
      ...design,
      edges: design.edges.map((edge) =>
        edge.id === "api-ledger" ? { ...edge, networkMs: 0 } : edge,
      ),
    };
    const solveAtThree = (each: typeof design) =>
      solve(
        { design: each, workload: scenario.workload, registryVersion: "test", trafficFactor: 3 },
        { components: COMPONENTS },
      );
    const split = solveAtThree(design);
    const local = solveAtThree(inOneRegion);
    const splitApi = split.nodes.api;
    const localApi = local.nodes.api;

    expect(splitApi?.status).toBe("queueing");
    expect(splitApi?.throughputRps).toBeLessThan(splitApi?.offeredRps ?? 0);
    expect(localApi?.status).toBe("healthy");
    expect(localApi?.throughputRps).toBeCloseTo(localApi?.offeredRps ?? 0, 6);
  });

  it("is met once the crossing stops being on the caller's clock", () => {
    /*
     * The repair, and the only kind that works. Two obvious moves do not —
     * doubling the API tier and serving reads locally both leave the p99 where
     * it was — and the measured note beside the starter has those figures.
     */
    const scenario = scenarioOrThrow("region.split");
    const design = buildScenarioStarterDesign(scenario);
    const inOneRegion = {
      ...design,
      edges: design.edges.map((edge) =>
        edge.id === "api-ledger" ? { ...edge, networkMs: 0 } : edge,
      ),
    };
    const result = solve(
      {
        design: inOneRegion,
        workload: scenario.workload,
        registryVersion: "test",
        trafficFactor: 1,
      },
      { components: COMPONENTS },
    );

    expect(statuses(gradeObjectives(scenario.objectives, result.system))).toEqual({
      latencyP99Ms: "pass",
      errorRate: "pass",
    });
  });
});

describe("every starter the corpus ships", () => {
  it("converges at each position the traffic slider takes", () => {
    // The headroom ladder solves nine rungs, and a user can drag the slider to
    // any of these. A starter lost its steady state at 10× and at 12.25× in a
    // prototype that every rung passed.
    const topRung = Math.max(...TRAFFIC_LADDER);
    const positions = Array.from(
      { length: Math.round(topRung / TRAFFIC_STEP) },
      (_, index) => (index + 1) * TRAFFIC_STEP,
    );
    const unsettled = [...buildScenarioRegistry().values()].flatMap((scenario) => {
      const design = buildScenarioStarterDesign(scenario);

      return positions
        .filter((trafficFactor) => {
          const result = solve(
            { design, workload: scenario.workload, registryVersion: "test", trafficFactor },
            { components: COMPONENTS },
          );

          return !isConverged(result);
        })
        .map((trafficFactor) => `${scenario.id} at ${String(trafficFactor)}×`);
    });

    expect(unsettled).toEqual([]);
  });
});
