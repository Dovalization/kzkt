import { createScenarioSeedDesign } from "kzkt/design/new-design";
import { loadComponentRegistry, loadScenarioRegistry } from "kzkt/registry/loader";
import { type Attempt } from "kzkt/scenario/attempt";
import { getSloDelta, toVerdict } from "kzkt/scenario/verdict";
import { describe, expect, it } from "vitest";

/**
 * The verdict, which is the reason attempts are stored at all.
 *
 * Everything here re-solves from a stored design. That is the property the
 * whole phase leans on — `solve()` is pure, so an attempt keeps its figures
 * without keeping its numbers — and it is why a verdict can be graded long
 * after the fact against a scenario's own SLOs.
 */

const COMPONENTS = loadComponentRegistry();

const scenarioOrThrow = (id: string) => {
  const scenario = loadScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

const SCENARIO = scenarioOrThrow("checkout.fan-out");

/** The starter, submitted at some traffic factor. */
const attemptAt = (trafficFactor: number, submittedAt: number): Attempt => ({
  design: createScenarioSeedDesign(SCENARIO),
  workload: SCENARIO.workload,
  trafficFactor,
  registryVersion: "test",
  submittedAt,
});

describe("grading a submission", () => {
  it("has nothing to say before anything is submitted", () => {
    expect(toVerdict([], SCENARIO, COMPONENTS)).toBeUndefined();
  });

  it("grades the starter as passing at the load it was built for", () => {
    const verdict = toVerdict([attemptAt(1, 1_000)], SCENARIO, COMPONENTS);

    expect(verdict?.latest.met).toBe(2);
    expect(verdict?.latest.gradable).toBe(2);
    expect(verdict?.latest.ordinal).toBe(1);
  });

  it("grades the same design as failing at eight times the load", () => {
    // The figures are the starter's own, from `scenario-solve.test.ts`: quiet
    // through 4x, apart at 8x. A verdict that could not tell those apart would
    // be grading the design rather than the attempt.
    const verdict = toVerdict([attemptAt(8, 1_000)], SCENARIO, COMPONENTS);

    expect(verdict?.latest.met).toBe(0);
    expect(verdict?.latest.gradable).toBe(2);
  });

  it("has no previous attempt to compare a first submission against", () => {
    expect(toVerdict([attemptAt(1, 1_000)], SCENARIO, COMPONENTS)?.previous).toBeUndefined();
  });
});

describe("comparing two attempts", () => {
  const attempts = [attemptAt(8, 1_000), attemptAt(1, 2_000)];

  it("reads the last two, newest as latest", () => {
    const verdict = toVerdict(attempts, SCENARIO, COMPONENTS);

    expect(verdict?.latest.ordinal).toBe(2);
    expect(verdict?.latest.attempt.submittedAt).toBe(2_000);
    expect(verdict?.previous?.ordinal).toBe(1);
  });

  it("shows the improvement, which is the sentence the phase exists for", () => {
    const verdict = toVerdict(attempts, SCENARIO, COMPONENTS);

    expect(verdict?.previous?.met).toBe(0);
    expect(verdict?.latest.met).toBe(2);
  });

  it("states the p99 delta as a number a user would say", () => {
    const verdict = toVerdict(attempts, SCENARIO, COMPONENTS);
    if (!verdict) throw new Error("two attempts should produce a verdict");

    // 8x answers in 482ms and 1x in 86.6ms, so the second attempt is faster and
    // the delta is negative. A positive number here would mean the sign
    // convention had flipped, which is exactly the bug a user cannot see.
    const delta = getSloDelta("p99", verdict);
    expect(delta).toBeDefined();
    expect(delta).toBeLessThan(0);
  });

  it("counts only the last two, however many were made", () => {
    const many = [attemptAt(8, 1_000), attemptAt(8, 2_000), attemptAt(1, 3_000)];
    const verdict = toVerdict(many, SCENARIO, COMPONENTS);

    expect(verdict?.latest.ordinal).toBe(3);
    expect(verdict?.previous?.ordinal).toBe(2);
  });
});

describe("a metric solve() does not report", () => {
  const costOnly = {
    ...SCENARIO,
    slos: [{ metric: "costMonthly", op: "<=", value: 100, unit: "usd_month" } as const],
  };

  it("has no delta rather than a zero one, absent a rate", () => {
    // `costMonthly` grades `not-modelled` without a rate, and a zero delta
    // would read as "no change" rather than "no answer".
    const verdict = toVerdict([attemptAt(1, 1_000), attemptAt(1, 2_000)], costOnly, COMPONENTS);
    if (!verdict) throw new Error("two attempts should produce a verdict");

    expect(verdict.latest.gradable).toBe(0);
    expect(getSloDelta("costMonthly", verdict)).toBeUndefined();
  });

  it("grades once a rate turns costUnits into a currency", () => {
    const verdict = toVerdict(
      [attemptAt(1, 1_000), attemptAt(1, 2_000)],
      costOnly,
      COMPONENTS,
      1_000_000, // absurdly high, so the budget of 100 is unmistakably failed
    );
    if (!verdict) throw new Error("two attempts should produce a verdict");

    expect(verdict.latest.gradable).toBe(1);
    expect(verdict.latest.met).toBe(0);
    // Same traffic on both attempts, so the same fleet and the same bill.
    expect(getSloDelta("costMonthly", verdict)).toBe(0);
  });

  it("moves the bill when the traffic moves, now that a fleet can grow", () => {
    /*
     * This assertion used to be `toBe(0)` at 1x against 8x, on a comment
     * reading "the starter's fleet is fixed regardless of `trafficFactor`" —
     * which was true of every design in the corpus and is the thing
     * `Node.autoscale` exists to stop being true. A cost objective that could
     * not respond to load was a budget nobody could bust by growing.
     *
     * `checkout.fan-out` autoscales its load balancer, its API tier and its
     * mailer, so eight times the traffic buys machines and the delta is what
     * they cost.
     */
    const verdict = toVerdict(
      [attemptAt(1, 1_000), attemptAt(8, 2_000)],
      costOnly,
      COMPONENTS,
      1_000_000,
    );
    if (!verdict) throw new Error("two attempts should produce a verdict");

    expect(getSloDelta("costMonthly", verdict)).toBeGreaterThan(0);
  });
});
