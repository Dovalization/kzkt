import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { beforeAll, describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

const components = buildComponentRegistry();

/** What the manifest import makes of a Redis fork that it does not know: A53, A54. */
const design = (valkey: Partial<NodeInstance> = {}): Design => ({
  title: "Cart",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "cart", componentId: "app-server", replicas: 2 },
    {
      id: "valkey",
      componentId: "app-server",
      replicas: 3,
      label: "valkey-cart",
      params: { serviceTimeP50Ms: 2 },
      provenance: { componentId: { source: "assumed" }, replicas: { source: "assumed" } },
      ...valkey,
    },
  ],
  edges: [
    {
      id: "client-cart",
      from: { nodeId: "client" },
      to: { nodeId: "cart" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "cart-valkey",
      from: { nodeId: "cart" },
      to: { nodeId: "valkey" },
      mode: "sync",
      fanout: 2,
    },
  ],
});

const scene = (start: Design): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design: start, workload: undefined },
});

function ValkeyPanel() {
  const store = useDesignStore();
  const held = useDesign((state) => state.design);
  const node = held.nodes.find((each) => each.id === "valkey");
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !component) throw new Error("the design should hold the node");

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

const open = (start: Design = design()) =>
  render(
    <CanvasProviders scene={scene(start)}>
      <ValkeyPanel />
    </CanvasProviders>,
  );

const written = (): { node: NodeInstance; edges: number } =>
  JSON.parse(screen.getByLabelText("written").textContent) as {
    node: NodeInstance;
    edges: number;
  };

const replicasField = () => screen.getByRole("textbox", { name: "Replicas" });
const guessTag = () => screen.getByRole("button", { name: "Guessed" });

/** Focus the field, which opens its panel without opening a select, and choose Stated there. */
const chooseStated = async (
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  panelName: string,
) => {
  act(() => {
    field.focus();
  });
  const panel = await screen.findByRole("dialog", { name: panelName });
  await user.click(within(panel).getByRole("button", { name: "Assumed" }));
};

// cmdk scrolls the highlighted row into view, and jsdom has no scrolling.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

describe("the component of a node, in the inspector (A54)", () => {
  it("has no field for the component, which the ⋯ menu changes", () => {
    open();

    expect(screen.queryByRole("combobox", { name: "Component" })).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toBeVisible();
  });

  it("names the component under every node, whatever the node is called", () => {
    open(design({ label: "valkey-cart" }));
    expect(screen.getByRole("button", { name: "App server", expanded: false })).toBeVisible();
    expect(screen.queryByText("Compute")).toBeNull();
    cleanup();

    open(design({ label: undefined }));
    expect(screen.getByRole("heading", { name: "App server" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "App server", expanded: false })).toBeVisible();
  });

  it("tags a component that the import guessed, and says where the guess came from", async () => {
    const user = userEvent.setup();
    open();

    await user.click(guessTag());

    expect(
      await screen.findByText("The import guessed this component from the manifest."),
    ).toBeVisible();
  });

  it("accepts a guessed component without a change to it", async () => {
    const user = userEvent.setup();
    open();

    await user.click(guessTag());
    await user.click(await screen.findByRole("button", { name: "Accept" }));

    expect(written().node.componentId).toBe("app-server");
    expect(written().node.provenance).toEqual({ replicas: { source: "assumed" } });
    expect(screen.queryByRole("button", { name: "Guessed" })).toBeNull();
  });

  it("gives the focus to the next control after Accept, as the tag goes", async () => {
    const user = userEvent.setup();
    open();

    await user.click(guessTag());
    await user.click(await screen.findByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add owner" })).toHaveFocus();
    });
  });

  it("changes a guessed component from the palette, and the tag goes with the guess", async () => {
    const user = userEvent.setup();
    open();

    await user.click(guessTag());
    await user.click(await screen.findByRole("button", { name: "Change component" }));
    const palette = await screen.findByRole("dialog", { name: "Change valkey-cart to…" });
    await user.click(within(palette).getByRole("option", { name: "Cache" }));

    expect(written()).toEqual({
      node: {
        id: "valkey",
        componentId: "cache",
        replicas: 3,
        label: "valkey-cart",
        provenance: { replicas: { source: "assumed" } },
      },
      edges: 2,
    });
    expect(screen.queryByRole("button", { name: "Guessed" })).toBeNull();
  });

  it("has no tag for a component that the design states", () => {
    open(design({ provenance: undefined }));

    expect(screen.queryByRole("button", { name: "Guessed" })).toBeNull();
  });

  it("shows the replicas, with a mark when the import assumed them", async () => {
    const user = userEvent.setup();
    open();

    expect(replicasField()).toHaveValue("3");
    expect(replicasField()).toHaveAccessibleDescription(/Source: Filled in\./);

    await chooseStated(user, replicasField(), "Replicas");

    expect(written().node.provenance).toEqual({ componentId: { source: "assumed" } });
  });

  it("writes a typed replica count, and ignores a half-typed one", async () => {
    const user = userEvent.setup();
    open();
    const field = replicasField();

    await user.clear(field);
    expect(written().node.replicas).toBe(3);

    await user.type(field, "5");
    expect(written().node.replicas).toBe(5);
  });

  it("shows no mark for a replica count that the design states", () => {
    open(design({ provenance: undefined }));

    expect(replicasField()).toHaveAccessibleDescription(/How many copies/);
    expect(replicasField()).not.toHaveAccessibleDescription(/Source:/);
  });
});
