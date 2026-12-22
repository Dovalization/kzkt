import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

const design: Design = {
  title: "Checkout",
  nodes: [{ id: "api", componentId: "app-server", replicas: 1, label: "Checkout API" }],
  edges: [],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: undefined },
};

function Panel() {
  const store = useDesignStore();
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const component = components.get("app-server");
  if (!node || !component) throw new Error("the design should hold the node");

  const storedLabel = String(node.label);

  return (
    <>
      <output aria-label="stored label">{storedLabel}</output>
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

const open = () =>
  render(
    <CanvasProviders scene={scene}>
      <Panel />
    </CanvasProviders>,
  );

const storedLabel = () => screen.getByRole("status", { name: "stored label" });
const nameButton = (name = "Checkout API") =>
  screen.getByRole("button", { name, description: "Rename" });
const nameField = () => screen.getByRole("textbox", { name: "Name" });

describe("the name of a node, in its header", () => {
  it("is a button at rest, and a click edits it in place with the name selected", async () => {
    const user = userEvent.setup();
    open();

    await user.click(nameButton());

    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveValue("Checkout API");
    expect(nameField()).toHaveProperty("selectionStart", 0);
    expect(nameField()).toHaveProperty("selectionEnd", "Checkout API".length);
  });

  it("keeps a new name on Enter, as one undo step", async () => {
    const user = userEvent.setup();
    open();

    await user.click(nameButton());
    await user.clear(nameField());
    await user.type(nameField(), "Orders API{Enter}");

    expect(storedLabel()).toHaveTextContent("Orders API");
    expect(nameButton("Orders API")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedLabel()).toHaveTextContent("Checkout API");
  });

  it("keeps a new name when the field loses focus", async () => {
    const user = userEvent.setup();
    open();

    await user.click(nameButton());
    await user.clear(nameField());
    await user.type(nameField(), "Orders API");
    await user.tab();

    expect(storedLabel()).toHaveTextContent("Orders API");
  });

  it("drops the edit on Escape", async () => {
    const user = userEvent.setup();
    open();

    await user.click(nameButton());
    await user.clear(nameField());
    await user.type(nameField(), "Orders API{Escape}");

    expect(storedLabel()).toHaveTextContent("Checkout API");
    expect(nameButton()).toBeVisible();
  });

  it("falls back to the component's title when emptied", async () => {
    const user = userEvent.setup();
    open();

    await user.click(nameButton());
    await user.clear(nameField());
    await user.keyboard("{Enter}");

    expect(storedLabel()).toHaveTextContent("undefined");
    expect(nameButton("App server")).toBeVisible();
  });

  it("opens from the keyboard with Enter", async () => {
    const user = userEvent.setup();
    open();

    nameButton().focus();
    await user.keyboard("{Enter}");

    expect(nameField()).toHaveFocus();
  });
});
