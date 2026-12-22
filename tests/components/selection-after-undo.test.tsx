import { act, render, screen } from "@testing-library/react";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { buildNodeSelection } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useHasInspectorSubject } from "@/components/canvas/inspector-subject";

import type { CanvasScene } from "@/app/scenes";

function SubjectProbe() {
  const hasSubject = useHasInspectorSubject();
  return <p>{hasSubject ? "has a subject" : "no subject"}</p>;
}

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Undo",
      nodes: [{ id: "client", componentId: "client", replicas: 1 }],
      edges: [],
      layout: { client: { x: 0, y: 0 } },
    },
    workload: { ...buildDefaultWorkload("client"), rps: 100 },
  },
};

describe("the selection after an undo", () => {
  it("drops a node that the undo took away, so the inspector closes", () => {
    render(
      <CanvasProviders scene={scene}>
        <SubjectProbe />
      </CanvasProviders>,
    );
    const design = window.designStore;
    const interaction = window.interactionStore;
    if (!design || !interaction) throw new Error("the stores should be on window in a test");

    act(() => {
      design.getState().dispatch(
        {
          op: "addNode",
          node: { id: "api", componentId: "app-server", replicas: 1 },
          layout: { x: 400, y: 0 },
        },
        "placed App server",
      );
      interaction.getState().setSelection(buildNodeSelection(["api"]));
    });
    expect(screen.getByText("has a subject")).toBeInTheDocument();

    act(() => {
      design.getState().undo();
    });

    expect(interaction.getState().selection.nodes.size).toBe(0);
    expect(screen.getByText("no subject")).toBeInTheDocument();
  });

  it("keeps a node that is still there", () => {
    render(
      <CanvasProviders scene={scene}>
        <SubjectProbe />
      </CanvasProviders>,
    );
    const design = window.designStore;
    const interaction = window.interactionStore;
    if (!design || !interaction) throw new Error("the stores should be on window in a test");

    act(() => {
      interaction.getState().setSelection(buildNodeSelection(["client"]));
      design
        .getState()
        .dispatch({ op: "setNodeLabel", nodeId: "client", label: "Shoppers" }, "named Shoppers");
    });

    expect(interaction.getState().selection.nodes.has("client")).toBe(true);
    expect(screen.getByText("has a subject")).toBeInTheDocument();
  });
});
