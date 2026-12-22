import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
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

const choose = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole("combobox", { name: "Component" }));
  await user.click(await screen.findByRole("option", { name }));
};

const componentField = () => screen.getByRole("combobox", { name: "Component" });
const replicasField = () => screen.getByRole("textbox", { name: "Replicas" });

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
  await user.click(within(panel).getByRole("button", { name: "Stated" }));
};

describe("the component of a node, in the inspector (A54)", () => {
  it("names the component that the node has", () => {
    open();

    expect(screen.getByRole("combobox", { name: "Component" })).toHaveTextContent("App server");
  });

  it("gives the component under a node that has a name of its own, and only the category under one that does not", () => {
    open(design({ label: "valkey-cart" }));
    expect(screen.getByText("App server · Compute")).toBeInTheDocument();
    cleanup();

    open(design({ label: undefined }));
    expect(screen.getByRole("heading", { name: "App server" })).toBeInTheDocument();
    expect(screen.getByText("Compute")).toBeInTheDocument();
  });

  it("lists each component of the registry, by category", async () => {
    const user = userEvent.setup();
    open();

    await user.click(screen.getByRole("combobox", { name: "Component" }));

    const offered = (await screen.findAllByRole("option")).map((option) => option.textContent);
    const everyName = [...components.values()].map((component) => component.title);
    expect([...offered].sort()).toEqual([...everyName].sort());
    expect(screen.getByRole("group", { name: "Storage" })).toBeInTheDocument();
  });

  it("changes the component, and keeps the node, its name and its edges", async () => {
    const user = userEvent.setup();
    open();

    await choose(user, "Cache");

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
    expect(screen.getByRole("combobox", { name: "Component" })).toHaveTextContent("Cache");
  });

  it("reverts the component and its settings on one undo", async () => {
    const user = userEvent.setup();
    const start = design();
    open(start);

    await choose(user, "Cache");
    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(written().node).toEqual(start.nodes[2]);
  });

  it("marks a component that the import assumed, and a choice removes the mark", async () => {
    const user = userEvent.setup();
    open();

    expect(componentField()).toHaveAccessibleDescription(/Source: Assumed\./);

    await choose(user, "Cache");

    expect(componentField()).not.toHaveAccessibleDescription(/Source:/);
  });

  it("lets a user confirm an assumed component without a change to it", async () => {
    const user = userEvent.setup();
    open();

    await chooseStated(user, componentField(), "Component");

    expect(written().node.componentId).toBe("app-server");
    expect(written().node.provenance).toEqual({ replicas: { source: "assumed" } });
  });

  it("shows the replicas, with a mark when the import assumed them", async () => {
    const user = userEvent.setup();
    open();

    expect(replicasField()).toHaveValue("3");
    expect(replicasField()).toHaveAccessibleDescription(/Source: Assumed\./);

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

  it("shows no mark for a component and a replica count that the design states", () => {
    open(design({ provenance: undefined }));

    expect(componentField()).toHaveAccessibleDescription(/What this node is/);
    expect(componentField()).not.toHaveAccessibleDescription(/Source:/);
    expect(replicasField()).toHaveAccessibleDescription(/How many copies/);
    expect(replicasField()).not.toHaveAccessibleDescription(/Source:/);
  });
});
