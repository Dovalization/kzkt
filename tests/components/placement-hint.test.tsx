import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { PlacementHint } from "@/components/canvas/placement-hint";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

const buildScene = (keepsNodeIds?: readonly string[]): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  const starter = buildScenarioStarterDesign(scenario);
  const design =
    keepsNodeIds === undefined
      ? starter
      : {
          ...starter,
          nodes: starter.nodes.filter((node) => keepsNodeIds.includes(node.id)),
          edges: [],
        };

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...design, scenarioId: undefined },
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

const mount = (keepsNodeIds?: readonly string[], readOnly = false) =>
  render(
    <CanvasProviders scene={buildScene(keepsNodeIds)} readOnly={readOnly}>
      <BottomPanelProvider>
        <GestureControls />
        <PlacementHint />
      </BottomPanelProvider>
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

describe("the hint on a design that is one card alone", () => {
  const BUILD_HINT = "Add a component with +, then drag from a port to connect it";

  it("says how to build from it", () => {
    mount(["client"]);

    expect(screen.getByText(BUILD_HINT)).toBeVisible();
  });

  it("says what a click does instead while a card is held", async () => {
    const user = userEvent.setup();
    mount(["client"]);

    await user.click(screen.getByRole("button", { name: "hold" }));
    expect(screen.getByText("Click to place")).toBeVisible();
    expect(screen.queryByText(BUILD_HINT)).not.toBeInTheDocument();
  });

  it("says nothing once the design has more than one card", () => {
    mount(["client", "edge"]);

    expect(screen.queryByText(BUILD_HINT)).not.toBeInTheDocument();
  });

  it("says nothing on a read-only design, which refuses the add", async () => {
    const user = userEvent.setup();
    mount(["client"], true);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "hold" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
