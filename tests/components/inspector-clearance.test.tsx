import { useEffect } from "react";

import { act, render } from "@testing-library/react";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { useInspectorClearance } from "@/components/canvas/use-inspector-clearance";
import { SidebarProvider } from "@/components/ui/sidebar";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { ReactNode, RefObject } from "react";

const WIDTH = 1200;
const HEIGHT = 800;
const INSPECTOR_WIDTH = 376;

/** Two cards, the second far to the right: at the default camera it sits under the inspector. */
const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Near the right edge",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: -200, y: 0 }, api: { x: 420, y: 0 } },
    },
    workload: buildDefaultWorkload("client"),
  },
};

const sized = (element: HTMLElement | null, width: number, height: number): void => {
  if (!element) return;
  Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: height });
  Object.defineProperty(element, "offsetWidth", { configurable: true, value: width });
};

const held: { store?: InteractionStore } = {};
const holdStore = (store: InteractionStore): void => {
  held.store = store;
};

function Host({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const store = useInteractionStore();
  useInspectorClearance(hostRef);
  useEffect(() => {
    holdStore(store);
  }, [store]);
  return null;
}

function Frame({ hasSidebar, children }: { hasSidebar: boolean; children: ReactNode }) {
  return hasSidebar ? <SidebarProvider open>{children}</SidebarProvider> : children;
}

const mount = ({ hasSidebar = true } = {}) => {
  const hostRef: { current: HTMLDivElement | null } = { current: null };
  render(
    <CanvasProviders scene={scene}>
      <Frame hasSidebar={hasSidebar}>
        <div
          ref={(element) => {
            sized(element, WIDTH, HEIGHT);
            hostRef.current = element;
          }}
        />
        <div
          data-slot="sidebar-container"
          ref={(element) => {
            sized(element, INSPECTOR_WIDTH, HEIGHT);
          }}
        />
        <Host hostRef={hostRef} />
      </Frame>
    </CanvasProviders>,
  );
  const store = held.store;
  if (!store) throw new Error("the host should hold the interaction store");
  return store;
};

const select = (store: InteractionStore, nodeId: string): void => {
  act(() => {
    store
      .getState()
      .setSelection({ nodes: new Set([nodeId]), edges: new Set(), groups: new Set() });
  });
};

describe("the board pans clear of the inspector (A77)", () => {
  it("moves left when a selection would sit under the inspector", () => {
    const store = mount();
    const before = store.getState().camera;

    select(store, "api");

    expect(store.getState().camera.focusX).toBeGreaterThan(before.focusX);
    expect(store.getState().camera.focusY).toBe(before.focusY);
  });

  it("stays put when the selection is clear of it", () => {
    const store = mount();
    const before = store.getState().camera;

    select(store, "client");

    expect(store.getState().camera).toBe(before);
  });

  it("stays put on a board with no sidebar around it", () => {
    const store = mount({ hasSidebar: false });
    const before = store.getState().camera;

    select(store, "api");

    expect(store.getState().camera).toBe(before);
  });

  it("waits for the gesture that selected it to end", () => {
    const store = mount();
    const before = store.getState().camera;

    act(() => {
      store.getState().setGesture({ kind: "pan", lastScreenPoint: { x: 0, y: 0 } });
    });
    select(store, "api");
    expect(store.getState().camera).toBe(before);

    act(() => {
      store.getState().setGesture({ kind: "idle" });
    });
    expect(store.getState().camera.focusX).toBeGreaterThan(before.focusX);
  });
});
