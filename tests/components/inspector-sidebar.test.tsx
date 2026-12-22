import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { InspectorSidebar } from "@/components/canvas/inspector-sidebar";
import { InspectorToggle } from "@/components/canvas/inspector-toggle";
import { InteractionProvider } from "@/components/canvas/interaction-provider";
import { useSidebar } from "@/components/ui/sidebar";

function OpenState() {
  const { open } = useSidebar();
  return <p>{open ? "Inspector open" : "Inspector closed"}</p>;
}

const renderSidebar = () =>
  render(
    <InteractionProvider>
      <InspectorSidebar>
        <OpenState />
        <InspectorToggle />
      </InspectorSidebar>
    </InteractionProvider>,
  );

const selectNode = (nodeId: string | undefined) => {
  act(() => {
    window.interactionStore?.getState().setSelection({
      nodes: new Set(nodeId === undefined ? [] : [nodeId]),
      edges: new Set(),
      groups: new Set(),
    });
  });
};

describe("the inspector with nothing to show", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("stays closed, and its toggle is dimmed, with the reason for a screen reader and no tooltip", async () => {
    renderSidebar();

    const toggle = screen.getByRole("button", { name: "Show the inspector" });
    expect(screen.getByText("Inspector closed")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(toggle);
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(screen.getByText("Inspector closed")).toBeInTheDocument();

    expect(toggle).toHaveAccessibleDescription("Select something to show its inspector");
    await userEvent.hover(toggle);
    expect(screen.queryByRole("tooltip")).toBeNull();

    toggle.focus();
    expect(toggle).toHaveFocus();
  });

  it("opens on a selection, and closes when the selection goes", () => {
    renderSidebar();

    selectNode("orders");
    expect(screen.getByText("Inspector open")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide the inspector" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );

    selectNode(undefined);
    expect(screen.getByText("Inspector closed")).toBeInTheDocument();
  });

  it("stays closed for a selection with no single subject, such as a node and an edge", () => {
    renderSidebar();

    act(() => {
      window.interactionStore?.getState().setSelection({
        nodes: new Set(["orders"]),
        edges: new Set(["orders->records"]),
        groups: new Set(),
      });
    });
    expect(screen.getByText("Inspector closed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show the inspector" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("remembers a hidden inspector for the next selection, and a shown one too", async () => {
    renderSidebar();

    selectNode("orders");
    await userEvent.click(screen.getByRole("button", { name: "Hide the inspector" }));
    selectNode(undefined);
    selectNode("orders");
    expect(screen.getByText("Inspector closed")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show the inspector" }));
    selectNode(undefined);
    selectNode("orders");
    expect(screen.getByText("Inspector open")).toBeInTheDocument();
  });
});
