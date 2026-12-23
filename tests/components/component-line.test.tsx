import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Checkout",
      nodes: [{ id: "api", componentId: "app-server", replicas: 2, label: "Checkout API" }],
      edges: [],
    } satisfies Design,
    workload: undefined,
  },
};

function Panel() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const component = components.get("app-server");
  if (!node || !component) throw new Error("the design should hold the node");

  return <NodePanel node={node} component={component} state={undefined} />;
}

const renderPanel = () =>
  render(
    <CanvasProviders scene={scene}>
      <Panel />
    </CanvasProviders>,
  );

const componentButton = () => screen.getByRole("button", { name: "App server", expanded: false });
const panel = () => screen.queryByRole("dialog", { name: "App server" });

describe("the line under a node's name names its component and opens the component's panel", () => {
  it("opens the panel on a keyboard focus, with nothing about this node in it", async () => {
    renderPanel();

    componentButton().focus();

    const opened = await screen.findByRole("dialog", { name: "App server" });
    expect(opened).toHaveTextContent("Defaults");
    expect(opened).not.toHaveTextContent("Checkout API");
  });

  it("goes from the name into the panel with Tab, and back to the name with Escape", async () => {
    const user = userEvent.setup();
    renderPanel();

    componentButton().focus();
    await screen.findByRole("dialog", { name: "App server" });
    await user.tab();

    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(screen.getByRole("button", { name: "App server" })).toHaveFocus();
  });

  it("keeps the panel open when More opens the rest of the summary", async () => {
    const user = userEvent.setup();
    renderPanel();

    componentButton().focus();
    await screen.findByRole("dialog", { name: "App server" });
    await user.tab();
    await user.keyboard("{Enter}");

    expect(screen.getByText(/Most of what saturates/)).toHaveFocus();
    expect(panel()).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });

  it("closes the panel when the focus leaves the line and the panel", async () => {
    renderPanel();

    componentButton().focus();
    await screen.findByRole("dialog", { name: "App server" });
    screen.getByRole("button", { name: "Add a note" }).focus();

    await waitFor(() => {
      expect(panel()).toBeNull();
    });
  });

  it("leaves the caveats to the component's panel, and the node has no Caveats section", () => {
    renderPanel();

    expect(screen.queryByRole("heading", { name: "Caveats" })).toBeNull();
  });
});
