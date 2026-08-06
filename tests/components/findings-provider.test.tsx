import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { createScenarioSeedDesign } from "@/design/new-design";
import { loadScenarioRegistry } from "@/registry/loader";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "@/design/design";

/**
 * The gate, through the provider rather than through its predicate.
 *
 * `tests/findings-gate.test.ts` covers `shouldWithholdFindings` — the decision.
 * What it cannot reach is whether `FindingsProvider` asks it, and whether the
 * answer survives four layers of context to the consumers that read it. That is
 * the half MILESTONE-4.5 step 4 asks for, and the half a pure function cannot
 * give: the provider could stop calling the gate entirely and every existing
 * test would stay green.
 *
 * Mounted through `CanvasProviders` rather than a nest written out here, so
 * this exercises the arrangement that ships. A hand-rolled copy would prove
 * only that its own ordering works.
 */

vi.mock("idb-keyval", () => ({
  get: () => Promise.resolve(undefined),
  set: () => Promise.resolve(),
  del: () => Promise.resolve(),
}));

const SCENARIO_ID = FIXTURE_SCENARIO_ID;

const scenarioOrThrow = () => {
  const scenario = loadScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${SCENARIO_ID}\``);
  return scenario;
};

/** The findings that reached a consumer, as text an assertion can read. */
function FindingsProbe() {
  const findings = useFindings();

  return <output data-testid="findings">{findings.map((each) => each.ruleId).join(" ")}</output>;
}

const mount = (scene: CanvasScene) =>
  render(
    <CanvasProviders scene={scene}>
      <FindingsProbe />
    </CanvasProviders>,
  );

const firedFindings = () => screen.getByTestId("findings").textContent ?? "";

describe("findings reaching a consumer", () => {
  it("says nothing while a scenario is unsubmitted", () => {
    mount({ name: "scenario", scenarioId: SCENARIO_ID });

    expect(firedFindings()).toBe("");
  });

  it("says everything about the same design opened as a draft", () => {
    // The same nodes, the same edges, the same workload — only `scenarioId`
    // differs. Without this the first assertion could pass on a design that
    // simply has nothing wrong with it, which is exactly what a broken gate
    // would look like.
    const scenario = scenarioOrThrow();
    const asDraft: Design = {
      ...createScenarioSeedDesign(() => "design-id", scenario),
      scenarioId: undefined,
    };

    mount({
      name: "design",
      design: { id: "design-id", design: asDraft, workload: scenario.workload },
    });

    expect(firedFindings()).toContain("retry.without-timeout");
  });

  it("withholds the finding that design would otherwise show", () => {
    // Ties the two together. `checkout.fan-out` ships its retry finding IN the
    // starter, so before the gate it handed the reader the answer before they
    // had read the brief — the concrete thing being prevented.
    mount({ name: "scenario", scenarioId: SCENARIO_ID });

    expect(firedFindings()).not.toContain("retry.without-timeout");
  });
});
