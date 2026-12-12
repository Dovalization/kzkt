import { render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficControl } from "@/components/canvas/traffic-control";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

/** The fixture's own workload, with its request classes listed writes first. */
const buildWritesFirstScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  const requestClasses = [...scenario.workload.requestClasses].sort(
    (left, right) => Number(right.kind === "write") - Number(left.kind === "write"),
  );
  if (requestClasses[0]?.kind !== "write") throw new Error("the fixture should carry a write");

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: { ...scenario.workload, requestClasses },
    },
  };
};

describe("the read and write split in the header", () => {
  it("gives reads first, whatever order the workload lists them in", () => {
    render(
      <CanvasProviders scene={buildWritesFirstScene()}>
        <TrafficControl />
      </CanvasProviders>,
    );

    const shown = screen.getByRole("button", { name: /^Traffic, / }).textContent;

    expect(shown.indexOf("reads")).toBeGreaterThan(-1);
    expect(shown.indexOf("reads")).toBeLessThan(shown.indexOf("writes"));
  });
});
