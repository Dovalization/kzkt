import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficControl } from "@/components/canvas/traffic-control";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

const buildFixtureScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

describe("the traffic popover", () => {
  /*
   * jsdom has no layout, so the height itself is checked in the browser. What a unit test can
   * hold is that the popover is capped to the room the positioner reports and scrolls inside it:
   * without the cap, "What breaks first?" grew it past the window and the rate and the class
   * editor could not be reached.
   */
  it("is capped to the room in the window and scrolls inside it", async () => {
    render(
      <CanvasProviders scene={buildFixtureScene()}>
        <TrafficControl />
      </CanvasProviders>,
    );

    await userEvent.click(screen.getByRole("button", { name: /^Traffic, / }));

    const popover = await screen.findByRole("dialog", { name: "Traffic" });
    expect(popover).toHaveClass("max-h-(--available-height)");
    expect(popover).toHaveClass("overflow-y-auto");
  });
});
