import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { type Submission } from "kzkt/scenario/submission";
import { buildVerdict } from "kzkt/scenario/verdict";
import { describe, expect, it } from "vitest";

/**
 * The verdict, which is the reason attempts are stored at all.
 *
 * Everything here re-solves from a stored design. That is the property the
 * whole phase leans on — `solve()` is pure, so an attempt keeps its figures
 * without keeping its numbers — and it is why a verdict can be graded long
 * after the fact against a scenario's own SLOs.
 */

const COMPONENTS = buildComponentRegistry();

const scenarioOrThrow = (id: string) => {
  const scenario = buildScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

const SCENARIO = scenarioOrThrow("checkout.fan-out");

/** The starter, submitted at some traffic factor. */
const attemptAt = (trafficFactor: number, submittedAt: number): Submission => ({
  design: buildScenarioStarterDesign(SCENARIO),
  workload: SCENARIO.workload,
  trafficFactor,
  registryVersion: "test",
  submittedAtMs: submittedAt,
});

describe("grading a submission", () => {
  it("has nothing to say before anything is submitted", () => {
    expect(buildVerdict([], SCENARIO, COMPONENTS)).toBeUndefined();
  });

  it("grades the starter as passing at the load it was built for", () => {
    const verdict = buildVerdict([attemptAt(1, 1_000)], SCENARIO, COMPONENTS);

    expect(verdict?.latest.metCount).toBe(2);
    expect(verdict?.latest.gradableCount).toBe(2);
    expect(verdict?.latest.submissionNumber).toBe(1);
  });

  it("grades the same design as failing at eight times the load", () => {
    // The figures are the starter's own, from `scenario-solve.test.ts`: quiet
    // through 4x, apart at 8x. A verdict that could not tell those apart would
    // be grading the design rather than the attempt.
    const verdict = buildVerdict([attemptAt(8, 1_000)], SCENARIO, COMPONENTS);

    expect(verdict?.latest.metCount).toBe(0);
    expect(verdict?.latest.gradableCount).toBe(2);
  });

  it("has no previous attempt to compare a first submission against", () => {
    expect(buildVerdict([attemptAt(1, 1_000)], SCENARIO, COMPONENTS)?.previous).toBeUndefined();
  });
});

describe("comparing two submissions", () => {
  const submissions = [attemptAt(8, 1_000), attemptAt(1, 2_000)];

  it("reads the last two, newest as latest", () => {
    const verdict = buildVerdict(submissions, SCENARIO, COMPONENTS);

    expect(verdict?.latest.submissionNumber).toBe(2);
    expect(verdict?.latest.attempt.submittedAtMs).toBe(2_000);
    expect(verdict?.previous?.submissionNumber).toBe(1);
  });

  it("shows the improvement, which is the sentence the phase exists for", () => {
    const verdict = buildVerdict(submissions, SCENARIO, COMPONENTS);

    expect(verdict?.previous?.metCount).toBe(0);
    expect(verdict?.latest.metCount).toBe(2);
  });

  it("counts only the last two, however many were made", () => {
    const many = [attemptAt(8, 1_000), attemptAt(8, 2_000), attemptAt(1, 3_000)];
    const verdict = buildVerdict(many, SCENARIO, COMPONENTS);

    expect(verdict?.latest.submissionNumber).toBe(3);
    expect(verdict?.previous?.submissionNumber).toBe(2);
  });
});

describe("a metric solve() does not report", () => {
  const costOnly = {
    ...SCENARIO,
    objectives: [
      {
        metric: "costUsdPerMonth",
        comparison: "<=",
        threshold: 100,
        unit: "usd-per-month",
      } as const,
    ],
  };

  it("grades nothing, absent a rate", () => {
    // `costMonthly` grades `not-modelled` without a rate.
    const verdict = buildVerdict([attemptAt(1, 1_000), attemptAt(1, 2_000)], costOnly, COMPONENTS);
    if (!verdict) throw new Error("two attempts should produce a verdict");

    expect(verdict.latest.gradableCount).toBe(0);
  });

  it("grades once a rate turns costUnits into a currency", () => {
    const verdict = buildVerdict(
      [attemptAt(1, 1_000), attemptAt(1, 2_000)],
      costOnly,
      COMPONENTS,
      1_000_000, // absurdly high, so the budget of 100 is unmistakably failed
    );
    if (!verdict) throw new Error("two attempts should produce a verdict");

    expect(verdict.latest.gradableCount).toBe(1);
    expect(verdict.latest.metCount).toBe(0);
  });
});
