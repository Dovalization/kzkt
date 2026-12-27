import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { components } from "@/components/canvas/registry";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";

/** A node that is offered traffic and answers none of it has no utilisation to show. */

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Shop",
      nodes: [
        { id: "client", componentId: "client", label: "Shoppers", replicas: 1 },
        { id: "api", componentId: "app-server", label: "Shop API", replicas: 2 },
      ],
      edges: [
        {
          id: "client-api",
          from: { nodeId: "client" },
          to: { nodeId: "api" },
          mode: "sync",
          fanout: 1,
        },
      ],
    },
    workload: {
      rps: 100,
      requestClasses: [
        { id: "browse", label: "Browse", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

function PanelThatAnswersNothing() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const solved = useSolution().nodes.api;
  const component = node && components.get(node.componentId);
  if (!node || !component || !solved) return null;

  return <NodePanel node={node} component={component} state={{ ...solved, throughputRps: 0 }} />;
}

describe("the corner of a node that answers nothing", () => {
  it("shows a muted dash, and says why to a screen reader and on hover", async () => {
    const { container } = render(
      <CanvasProviders scene={scene}>
        <PanelThatAnswersNothing />
      </CanvasProviders>,
    );
    const corner = container.querySelector<HTMLElement>("[data-slot=status-corner]");
    if (!corner) throw new Error("the status should have a corner");
    const reason = "No request gets a response, so there is no utilisation to show.";

    expect(corner).toHaveTextContent(`—${reason}`);
    await userEvent.hover(within(corner).getByText("—"));
    expect(
      await screen.findByText(reason, { selector: "[data-slot=tooltip-content]" }),
    ).toBeVisible();
  });
});
