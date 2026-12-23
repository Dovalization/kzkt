import { useEffect } from "react";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { beforeAll, describe, expect, it } from "vitest";

import { buildNodeSelection } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

const components = buildComponentRegistry();

const valkey: NodeInstance = {
  id: "valkey",
  componentId: "app-server",
  replicas: 3,
  label: "valkey-cart",
  params: { serviceTimeP50Ms: 2 },
};

const design: Design = {
  title: "Cart",
  nodes: [{ id: "cart", componentId: "app-server", replicas: 2 }, valkey],
  edges: [
    {
      id: "cart-valkey",
      from: { nodeId: "cart" },
      to: { nodeId: "valkey" },
      mode: "sync",
      fanout: 2,
    },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: undefined },
};

interface HarnessProps {
  selected: readonly string[];
}

function Harness({ selected }: HarnessProps) {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const held = useDesign((state) => state.design);
  const node = held.nodes.find((each) => each.id === "valkey");
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !component) throw new Error("the design should hold the node");

  useEffect(() => {
    interaction.getState().setSelection(buildNodeSelection([...selected]));
  }, [interaction, selected]);

  const written = JSON.stringify({ node, edges: held.edges.length });

  return (
    <>
      <output aria-label="written">{written}</output>
      <button
        type="button"
        onClick={() => {
          store.getState().undo();
        }}
      >
        Undo
      </button>
      <NodePanel node={node} component={component} state={undefined} />
      <ComponentPalette onPlace={() => undefined} />
    </>
  );
}

const open = (selected: readonly string[] = ["valkey"]) =>
  render(
    <CanvasProviders scene={scene}>
      <Harness selected={selected} />
    </CanvasProviders>,
  );

const written = (): { node: NodeInstance; edges: number } =>
  JSON.parse(screen.getByLabelText("written").textContent) as {
    node: NodeInstance;
    edges: number;
  };

const openChange = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "Change component…" }));
  return screen.findByRole("dialog", { name: "Change valkey-cart to…" });
};

// cmdk scrolls the highlighted row into view, and jsdom has no scrolling.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

describe("Change component…, from the node's ⋯ menu", () => {
  it("opens the palette to change this node, with its component marked now", async () => {
    const user = userEvent.setup();
    open();

    const palette = await openChange(user);

    expect(within(palette).getByText("Change valkey-cart to…")).toBeVisible();
    const current = within(palette).getByRole("option", { name: "App server, now" });
    expect(current).toBeVisible();
    expect(current).toHaveAttribute("aria-selected", "true");
    expect(
      within(palette).getByText(/Keeps its name and connections\. Settings that the new component/),
    ).toBeVisible();
  });

  it("changes the component, keeps the name and the edges, and one undo brings it back (O1.6)", async () => {
    const user = userEvent.setup();
    open();

    const palette = await openChange(user);
    await user.click(within(palette).getByRole("option", { name: "Cache" }));

    expect(written()).toEqual({
      node: { id: "valkey", componentId: "cache", replicas: 3, label: "valkey-cart" },
      edges: 1,
    });
    expect(screen.queryByRole("dialog", { name: /^Change / })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(written().node).toEqual(valkey);
  });

  it("changes nothing when the component that it has now is chosen", async () => {
    const user = userEvent.setup();
    open();

    const palette = await openChange(user);
    await user.click(within(palette).getByRole("option", { name: "App server, now" }));

    expect(written().node).toEqual(valkey);
  });

  it("is offered for one selected node, and not for two", async () => {
    const user = userEvent.setup();
    open(["valkey", "cart"]);

    await user.click(screen.getByRole("button", { name: "More actions" }));

    expect(await screen.findByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Change component…" })).toBeNull();
  });
});
