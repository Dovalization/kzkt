import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const HINT = "Shows beside this edge on the board.";

const design = (label: string | undefined): Design => ({
  title: "Checkout",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1, label: "Checkout API" },
    { id: "orders", componentId: "app-server", replicas: 1, label: "Orders" },
  ],
  edges: [
    {
      id: "query",
      from: { nodeId: "api" },
      to: { nodeId: "orders" },
      mode: "sync",
      fanout: 1,
      ...(label === undefined ? {} : { label }),
    },
  ],
});

function Panel() {
  const store = useDesignStore();
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "query"));
  if (!edge) throw new Error("the design should hold the edge");

  const storedLabel = edge.label ?? "(none)";
  const hasLabelKey = String("label" in edge);

  return (
    <>
      <output aria-label="stored label">{storedLabel}</output>
      <output aria-label="label key">{hasLabelKey}</output>
      <button
        type="button"
        onClick={() => {
          store.getState().undo();
        }}
      >
        Undo
      </button>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const open = (label?: string) => {
  const scene: CanvasScene = {
    name: "design",
    design: { id: "design-id", design: design(label), workload: undefined },
  };
  return render(
    <CanvasProviders scene={scene}>
      <Panel />
    </CanvasProviders>,
  );
};

const storedLabel = () => screen.getByRole("status", { name: "stored label" });
const labelButton = (name: string | RegExp) =>
  screen.getByRole("button", { name, description: HINT });
const labelField = () => screen.getByRole("textbox", { name: "Label" });

describe("the label of an edge, in its header", () => {
  it("offers to add one where there is none, and edits it in place", async () => {
    const user = userEvent.setup();
    open();

    await user.click(labelButton("Add a label"));
    expect(labelField()).toHaveFocus();
    await user.type(labelField(), "fetch line items{Enter}");

    expect(storedLabel()).toHaveTextContent("fetch line items");
    expect(labelButton("fetch line items")).toBeVisible();
  });

  it("keeps a new label as one undo step", async () => {
    const user = userEvent.setup();
    open("fetch line items");

    await user.click(labelButton("fetch line items"));
    await user.clear(labelField());
    await user.type(labelField(), "read the cart{Enter}");
    expect(storedLabel()).toHaveTextContent("read the cart");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedLabel()).toHaveTextContent("fetch line items");
  });

  it("keeps a new label when the field loses focus, and drops the edit on Escape", async () => {
    const user = userEvent.setup();
    open("fetch line items");

    await user.click(labelButton("fetch line items"));
    await user.type(labelField(), " now{Escape}");
    expect(storedLabel()).toHaveTextContent("fetch line items");

    await user.click(labelButton("fetch line items"));
    await user.clear(labelField());
    await user.type(labelField(), "read the cart");
    await user.tab();
    expect(storedLabel()).toHaveTextContent("read the cart");
  });

  it("goes from the design when emptied", async () => {
    const user = userEvent.setup();
    open("fetch line items");

    await user.click(labelButton("fetch line items"));
    await user.clear(labelField());
    await user.keyboard("{Enter}");

    expect(screen.getByRole("status", { name: "label key" })).toHaveTextContent("false");
    expect(labelButton("Add a label")).toBeVisible();
  });

  it("keeps the whole text reachable when it is cut", () => {
    const long = "queue the receipt for the nightly export to the finance ledger";
    open(long);

    expect(labelButton(long)).toBeVisible();
    const shown = screen.getByText(long, { selector: "header span" });
    expect(shown).toHaveClass("truncate");
  });

  it("follows the call in the tab order, and opens from the keyboard with Enter", async () => {
    const user = userEvent.setup();
    open("fetch line items");

    screen.getByRole("combobox", { name: "Call: Synchronous" }).focus();
    await user.tab();
    expect(labelButton("fetch line items")).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(labelField()).toHaveFocus();
  });

  it("is no longer a line of the form", () => {
    open("fetch line items");

    expect(screen.queryByRole("textbox", { name: "Label" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Call" })).toBeNull();
  });
});

describe("the call of an edge, in its header", () => {
  it("lists the three calls, each with one line and what is not counted under them, and follows the arrow keys", async () => {
    const user = userEvent.setup();
    open();

    screen.getByRole("combobox", { name: "Call: Synchronous" }).focus();
    await user.keyboard("{Enter}");
    const items = await screen.findAllByRole("option");

    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
      "Synchronous",
      "Asynchronous",
      "Awaited",
    ]);
    expect(screen.getByRole("option", { name: "Awaited" })).toHaveAccessibleDescription(
      "Asynchronous, and the caller waits for a reply.",
    );
    expect(screen.getByRole("listbox")).toHaveAccessibleDescription(
      "Not counted for asynchronous and awaited calls: a backlog, data that arrives late, and the order of messages.",
    );
    await user.keyboard("{ArrowDown}{Enter}");

    expect(await screen.findByRole("combobox", { name: "Call: Asynchronous" })).toBeVisible();
  });
});
