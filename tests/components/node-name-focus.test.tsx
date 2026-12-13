import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { NodeInstance } from "kzkt/design/design";

/**
 * A placement asks the inspector to focus the new node's name, so the next keys name it.
 *
 * The board sets `nameFocusNodeId` when it places a card (`board.tsx`), and the field takes focus
 * once and clears the request. Without it, the new card was selected and focus stayed on the page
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

const renderPanel = () => {
  if (!component) throw new Error("the registry should carry the app server");

  return render(
    <CanvasProviders scene={scene}>
      <CaptureInteraction />
      <NodePanel node={node} component={component} state={undefined} />
    </CanvasProviders>,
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

    expect(screen.getByRole("textbox", { name: /Name/ })).not.toHaveFocus();
  });

  it("leaves focus alone when the request names another node", () => {
    renderPanel();

    act(() => {
      tap.store?.getState().requestNameFocus("another");
    });

    expect(screen.getByRole("textbox", { name: /Name/ })).not.toHaveFocus();
  });
});
