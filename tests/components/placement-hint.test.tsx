import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { PlacementHint } from "@/components/canvas/placement-hint";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

const buildScene = (): CanvasScene => {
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

function GestureControls() {
  const interaction = useInteractionStore();
  const holdCard = () => {
    interaction.getState().setGesture({
      kind: "placement",
      component: "queue",
      at: { x: 0, y: 0 },
      from: undefined,
    });
  };
  const putCardDown = () => {
    interaction.getState().setGesture({ kind: "idle" });
  };

  return (
    <>
      <button onClick={holdCard}>hold</button>
      <button onClick={putCardDown}>put down</button>
    </>
  );
}

const mount = () =>
  render(
    <CanvasProviders scene={buildScene()}>
      <GestureControls />
      <PlacementHint />
    </CanvasProviders>,
  );

describe("the hint while a card is in hand", () => {
  it("says nothing on an idle board", () => {
    mount();

    expect(screen.queryByText("Click to place")).not.toBeInTheDocument();
  });

  it("says what a click does while a card is held, and stops when it is put down", async () => {
    const user = userEvent.setup();
    mount();

    await user.click(screen.getByRole("button", { name: "hold" }));
    expect(screen.getByText("Click to place")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "put down" }));
    expect(screen.queryByText("Click to place")).not.toBeInTheDocument();
  });
});
