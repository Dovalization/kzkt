import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { PLACEMENT_FOCUS_ATTRIBUTE } from "@/board/interaction/keyboard-controls";
import { buildNodeSelection, createInteractionStore, EMPTY_SELECTION } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { SidebarProvider } from "@/components/ui/sidebar";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { NodeInstance } from "kzkt/design/design";

/**
 * A placement asks the inspector to focus the new node's name, so the next keys name it.
 *
 * The board sets `nameFocusNodeId` when it places a card (`board.tsx`). The name in the header opens
 * as a field, takes focus once, and clears the request. Otherwise the name is a button at rest. Without it, the new card was selected and focus stayed on the page
 * body, where typed letters did nothing.
 */

const node: NodeInstance = { id: "placed", componentId: "app-server", replicas: 1 };
const component = COMPONENT_REGISTRY.get("app-server");

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "One card",
      nodes: [node],
      edges: [],
      layout: { placed: { x: 0, y: 0 } },
    },
    workload: { rps: 100, requestClasses: [] },
  },
};

const tap: { store?: InteractionStore } = {};

function CaptureInteraction() {
  const store = useInteractionStore();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return null;
}

const renderPanel = ({ isInspectorOpen }: { isInspectorOpen?: boolean } = {}) => {
  if (!component) throw new Error("the registry should carry the app server");

  const panel = (
    <CanvasProviders scene={scene}>
      <CaptureInteraction />
      <NodePanel node={node} component={component} state={undefined} />
    </CanvasProviders>
  );
  return render(
    isInspectorOpen === undefined ? (
      panel
    ) : (
      <SidebarProvider open={isInspectorOpen}>{panel}</SidebarProvider>
    ),
  );
};

describe("the name field of a node that was just placed", () => {
  it("takes focus when the board asked for it, and clears the request", () => {
    renderPanel();

    act(() => {
      tap.store?.getState().requestNameFocus("placed");
    });

    expect(screen.getByRole("textbox", { name: /Name/ })).toHaveFocus();
    expect(tap.store?.getState().nameFocusNodeId).toBeUndefined();
  });

  it("leaves focus alone when the node was only selected", () => {
    renderPanel();

    expect(screen.getByRole("button", { name: "App server", description: "Rename" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("leaves focus alone when the request names another node", () => {
    renderPanel();

    act(() => {
      tap.store?.getState().requestNameFocus("another");
    });

    expect(screen.getByRole("button", { name: "App server", description: "Rename" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("takes no focus while the inspector is closed, and clears the request", () => {
    renderPanel({ isInspectorOpen: false });

    act(() => {
      tap.store?.getState().requestNameFocus("placed");
    });

    expect(screen.getByRole("button", { name: "App server", description: "Rename" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(tap.store?.getState().nameFocusNodeId).toBeUndefined();
  });

  it("drops the request when the selection leaves the node before the inspector shows it", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(buildNodeSelection(["placed"]));
    interaction.getState().requestNameFocus("placed");

    interaction.getState().setSelection(buildNodeSelection(["placed", "another"]));
    expect(interaction.getState().nameFocusNodeId).toBe("placed");
    interaction.getState().setSelection(EMPTY_SELECTION);

    expect(interaction.getState().nameFocusNodeId).toBeUndefined();
  });

  it("lends the board its keys until the user types a name", async () => {
    const user = userEvent.setup();
    renderPanel({ isInspectorOpen: true });

    act(() => {
      tap.store?.getState().requestNameFocus("placed");
    });
    const name = screen.getByRole("textbox", { name: /Name/ });
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute(PLACEMENT_FOCUS_ATTRIBUTE);

    await user.keyboard("a");

    expect(name).not.toHaveAttribute(PLACEMENT_FOCUS_ATTRIBUTE);
  });
});
