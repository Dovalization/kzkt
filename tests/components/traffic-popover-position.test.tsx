import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { createElement, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficControl } from "@/components/canvas/traffic-control";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Popover } from "@base-ui/react/popover";

const positioners = vi.hoisted(
  () => [] as ComponentProps<typeof Popover.Positioner>["collisionAvoidance"][],
);

vi.mock("@base-ui/react/popover", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@base-ui/react/popover")>();
  const RecordingPositioner = (props: ComponentProps<typeof actual.Popover.Positioner>) => {
    positioners.push(props.collisionAvoidance);
    return createElement(actual.Popover.Positioner, props);
  };
  return { ...actual, Popover: { ...actual.Popover, Positioner: RecordingPositioner } };
});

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

describe("the traffic popover under its trigger", () => {
  /*
   * Where it sits is measured in the browser, because jsdom has no layout. What a unit test can
   * hold is the instruction to the positioner. By default a popover that grows taller than the room
   * below flips to the right of its trigger, and each "Add a request class" then moved the
   * button, and the next click at its old place landed on the board and closed the popover.
   */
  it("never leaves the space below its trigger for the side", async () => {
    render(
      <CanvasProviders scene={buildFixtureScene()}>
        <TrafficControl />
      </CanvasProviders>,
    );

    await userEvent.click(screen.getByRole("button", { name: /^Traffic, / }));
    await screen.findByRole("dialog", { name: "Traffic" });

    expect(positioners.at(-1)).toMatchObject({ side: "none", fallbackAxisSide: "none" });
  });
});
