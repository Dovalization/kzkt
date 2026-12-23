import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";

/** An app server whose threads all wait on a slow third party, so it refuses with room to spare. */
const fullPool: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "A full pool",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "api",
          componentId: "app-server",
          label: "Checkout API",
          replicas: 4,
          params: { concurrency: 8 },
        },
        {
          id: "pay",
          componentId: "external-api",
          label: "Payments",
          replicas: 1,
          params: { serviceTimeP50Ms: 2000, serviceTimeP99Ms: 4000 },
        },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
        { id: "out", from: { nodeId: "api" }, to: { nodeId: "pay" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: 0, y: 0 }, api: { x: 300, y: 0 }, pay: { x: 600, y: 0 } },
    },
    workload: {
      rps: 500,
      requestClasses: [
        { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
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

const hostRef = { current: null };

const hoverBadgeGroup = (index: number) => {
  act(() => {
    tap.store?.getState().setHovered({
      kind: "badgeGroup",
      nodeId: "api",
      index,
      screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    });
  });
};

const open = () => {
  render(
    <CanvasProviders scene={fullPool}>
      <CaptureInteraction />
      <StatusBadgeTooltip hostRef={hostRef} />
    </CanvasProviders>,
  );
};

const panelText = () =>
  [...document.querySelectorAll("[data-slot=tooltip-content]")]
    .map((panel) => panel.textContent)
    .join(" ");

describe("the panel of a full pool's mark", () => {
  it("names the node that the threads wait on as a link, under the load bar", async () => {
    open();
    const texts: string[] = [];
    for (const index of [0, 1, 2]) {
      hoverBadgeGroup(index);
      texts.push(panelText());
      if (screen.queryByText(/Every thread waits on a call/)) break;
    }

    expect(await screen.findByText(/Every thread waits on a call/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Payments" })).toBeInTheDocument();
    expect(texts.at(-1)).toContain("Pool exhausted");
  });

  it("stays open as a popover where it is kept, and Escape closes it", async () => {
    open();
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "badgeGroup",
          nodeId: "api",
          index: 0,
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        },
        isFromKeyboard: true,
      });
    });

    const panel = await screen.findByRole("dialog");
    expect(panel).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");

    expect(tap.store?.getState().kept).toBeUndefined();
  });

  it("closes a kept panel when the camera moves", () => {
    open();
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "badgeGroup",
          nodeId: "api",
          index: 0,
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        },
        isFromKeyboard: false,
      });
    });

    act(() => {
      const state = tap.store?.getState();
      state?.setCamera({ ...state.camera, zoom: state.camera.zoom * 2 });
    });

    expect(tap.store?.getState().kept).toBeUndefined();
  });
});
