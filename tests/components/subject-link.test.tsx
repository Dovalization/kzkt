import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { SubjectLink } from "@/components/canvas/subject-link";

import type { CanvasScene } from "@/app/scenes";
import type { LinkedSubject } from "@/board/subject-links";
import type { Design, Edge } from "kzkt/design/design";

const call = (id: string, from: string, to: string, label?: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...(label === undefined ? {} : { label }),
});

const design: Design = {
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1, label: "Shoppers" },
    { id: "api", componentId: "app-server", replicas: 2, label: "Checkout API" },
    { id: "db", componentId: "sql-store", replicas: 2, label: "Orders DB" },
  ],
  edges: [
    call("entry", "client", "api"),
    call("reads", "api", "db", "reads"),
    { ...call("writes", "api", "db", "writes"), mode: "async" },
  ],
  groups: [{ id: "zone", label: "Checkout zone", tags: [], childIds: ["api", "db"] }],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: { ...buildDefaultWorkload("client"), rps: 100 } },
};

type InteractionStore = ReturnType<typeof useInteractionStore>;

const mount = (subject: LinkedSubject) => {
  const held: { store?: InteractionStore } = {};
  function Capture() {
    held.store = useInteractionStore();
    return null;
  }
  const renderTree = () => (
    <CanvasProviders scene={scene}>
      <Capture />
      <SubjectLink subject={{ ...subject }} />
    </CanvasProviders>
  );
  const view = render(renderTree());
  const { store } = held;
  if (!store) throw new Error("the providers should hold an interaction store");
  return { ...view, store, renderTree };
};

describe("a link to a node, an edge or a group", () => {
  it("names a node by its display name", () => {
    mount({ kind: "node", nodeId: "api" });

    expect(screen.getByRole("button", { name: "Checkout API" })).toBeInTheDocument();
  });

  it("names an edge by its ends, and by what tells it from another edge with the same ends", () => {
    mount({ kind: "edge", edgeId: "reads" });

    expect(
      screen.getByRole("button", { name: "Checkout API to Orders DB · Sync" }),
    ).toBeInTheDocument();
  });

  it("marks an edge with the edge icon alone, and no icon for its ends", () => {
    mount({ kind: "edge", edgeId: "reads" });

    const icons = screen.getByRole("button").querySelectorAll("svg:not(.lucide-arrow-right)");

    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveClass("lucide-kzkt-edge");
  });

  it("has one line under an edge, from the first name to the last, and none under its icon", () => {
    mount({ kind: "edge", edgeId: "reads" });

    const lines = screen.getByRole("button").querySelectorAll(".border-b");

    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent("Checkout API to Orders DB");
    expect(lines[0]?.querySelector(".lucide-kzkt-edge")).toBeNull();
  });

  it("marks a node with the icon of its component", () => {
    mount({ kind: "node", nodeId: "api" });

    expect(screen.getByRole("button").querySelector("svg")).toHaveClass("lucide-server");
  });

  it("lights its subject on hover and on focus, and unlights it on leave and on blur", async () => {
    const { store } = mount({ kind: "node", nodeId: "api" });
    const link = screen.getByRole("button", { name: "Checkout API" });

    fireEvent.pointerEnter(link);
    expect(store.getState().linked).toEqual({ kind: "node", nodeId: "api" });
    fireEvent.pointerLeave(link);
    expect(store.getState().linked).toBeUndefined();

    await userEvent.tab();
    expect(link).toHaveFocus();
    expect(store.getState().linked).toEqual({ kind: "node", nodeId: "api" });
    await userEvent.tab();
    expect(store.getState().linked).toBeUndefined();
  });

  it("is not the hovered mark, and does not move the camera on a hover", () => {
    const { store } = mount({ kind: "edge", edgeId: "entry" });
    const camera = store.getState().camera;

    fireEvent.pointerEnter(screen.getByRole("button", { name: "Shoppers to Checkout API" }));

    expect(store.getState().hovered).toBeUndefined();
    expect(store.getState().camera).toBe(camera);
  });

  it("unlights its subject when it unmounts, because a panel can close under the pointer", () => {
    const { store, unmount } = mount({ kind: "node", nodeId: "api" });
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Checkout API" }));

    unmount();

    expect(store.getState().linked).toBeUndefined();
  });

  it("keeps the light through a render of its parent", () => {
    const { store, rerender, renderTree } = mount({ kind: "node", nodeId: "api" });
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Checkout API" }));

    rerender(renderTree());

    expect(store.getState().linked).toEqual({ kind: "node", nodeId: "api" });
  });

  it("selects a node on a click, and asks once to bring it into view", async () => {
    const { store } = mount({ kind: "node", nodeId: "db" });

    await userEvent.click(screen.getByRole("button", { name: "Orders DB" }));

    expect([...store.getState().selection.nodes]).toEqual(["db"]);
    expect(store.getState().revealRequest).toEqual({
      subject: { kind: "node", nodeId: "db" },
      count: 1,
    });
  });

  it("names a group by its label, lights it on hover, and selects it on a click", async () => {
    const { store } = mount({ kind: "group", groupId: "zone" });
    const link = screen.getByRole("button", { name: "Checkout zone" });

    await userEvent.hover(link);
    expect(store.getState().linked).toEqual({ kind: "group", groupId: "zone" });

    await userEvent.click(link);
    expect([...store.getState().selection.groups]).toEqual(["zone"]);
    expect(store.getState().revealRequest).toEqual({
      subject: { kind: "group", groupId: "zone" },
      count: 1,
    });
  });

  it("selects an edge on a click, and asks once to bring it into view", async () => {
    const { store } = mount({ kind: "edge", edgeId: "writes" });

    await userEvent.click(
      screen.getByRole("button", { name: "Checkout API to Orders DB · Async" }),
    );

    expect([...store.getState().selection.edges]).toEqual(["writes"]);
    expect(store.getState().revealRequest.count).toBe(1);
  });
});
