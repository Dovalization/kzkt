import { useEffect } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const design: Design = {
  title: "Checkout",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 2, label: "Checkout API" },
    { id: "orders", componentId: "app-server", replicas: 2, label: "Orders" },
  ],
  edges: [
    { id: "query", from: { nodeId: "api" }, to: { nodeId: "orders" }, mode: "sync", fanout: 1 },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: undefined },
};

const bentDesign: Design = {
  ...design,
  routes: {
    query: {
      waypoints: [
        { x: 480, y: 96 },
        { x: 480, y: 240 },
      ],
    },
  },
};

function Panel() {
  const interaction = useInteractionStore();
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "query"));
  const edgeCount = useDesign((state) => state.design.edges.length);

  useEffect(() => {
    interaction
      .getState()
      .setSelection({ nodes: new Set(), edges: new Set(["query"]), groups: new Set() });
  }, [interaction]);

  if (!edge) return <output aria-label="edges">{edgeCount}</output>;
  const ends = `${edge.from.nodeId} → ${edge.to.nodeId}`;
  return (
    <>
      <output aria-label="ends">{ends}</output>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const open = (opened: Design = design) =>
  render(
    <CanvasProviders scene={{ ...scene, design: { ...scene.design, design: opened } }}>
      <Panel />
    </CanvasProviders>,
  );

const readBends = () => window.designStore?.getState().design.routes?.query?.waypoints ?? [];

describe("the edge's ⋯ menu", () => {
  it("offers the edge's actions from the board's right-click menu, and no node's", async () => {
    const user = userEvent.setup();
    open();

    await user.click(screen.getByRole("button", { name: "More actions" }));

    const [reverse, remove, ...others] = await screen.findAllByRole("menuitem");
    expect(reverse).toHaveAccessibleName("Reverse direction");
    expect(remove).toHaveAccessibleName("Delete");
    expect(others).toEqual([]);
  });

  it("reverses the edge", async () => {
    const user = userEvent.setup();
    open();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reverse direction" }));

    expect(screen.getByLabelText("ends")).toHaveTextContent("orders → api");
  });

  it("offers Reset route for a route drawn by hand, with its bends at the right", async () => {
    const user = userEvent.setup();
    open(bentDesign);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    const reset = await screen.findByRole("menuitem", { name: /^Reset route/ });
    expect(reset).toHaveTextContent(/^Reset route2 bends$/);

    await user.click(reset);
    expect(readBends()).toEqual([]);
  });

  it("deletes the edge", async () => {
    const user = userEvent.setup();
    open();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));

    expect(screen.getByLabelText("edges")).toHaveTextContent("0");
  });
});
