import { useEffect } from "react";

import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatErrorRate } from "kzkt/simulation/figure-format";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { useSolution } from "@/components/canvas/solution-provider";
import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";

import { setFocusShown } from "./focus-shown";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { SolveResult } from "kzkt/simulation/output";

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

const tap: { store?: InteractionStore; solution?: SolveResult } = {};

function CaptureInteraction() {
  const store = useInteractionStore();
  const solution = useSolution();

  useEffect(() => {
    tap.store = store;
    tap.solution = solution;
  }, [store, solution]);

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
  it("says the rule that explains the status, links the node, and takes no second mark", async () => {
    open();
    // The errors lead the row, so the status mark is the second group.
    hoverBadgeGroup(1);

    expect(
      await screen.findByText(/Every thread is taken by work or by calls that wait/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Payments" })).toBeInTheDocument();
    expect(panelText()).toContain("Thread pool full");
    expect(panelText()).not.toContain("Thread pool full,");
  });

  it("has the utilisation in its title bar, as the top of the inspector does, and leaves the share refused to Errors", async () => {
    open();
    hoverBadgeGroup(1);
    await screen.findByText(/Every thread is taken by work or by calls that wait/);
    const api = tap.solution?.nodes.api;
    const utilisationText = `${String(Math.round((api?.utilisation ?? 0) * 100))}%`;

    expect(api?.status).toBe("queueing");
    expect(screen.getByText(utilisationText)).toBeInTheDocument();
    expect(panelText()).not.toContain("Utilisation");
    expect(panelText()).not.toContain(" rps");
  });

  it("lists in Errors where the errors come from, as the inspector's Errors panel does", async () => {
    open();
    hoverBadgeGroup(0);
    const ownRow = (await screen.findByText("Refused here, thread pool full")).parentElement;
    const errorRate = tap.solution?.nodes.api?.errorRate ?? 0;

    expect(ownRow).toHaveTextContent(/^Refused here, thread pool full\d+(\.\d+)?%$/);
    expect(panelText()).toMatch(new RegExp(`^Errors${formatErrorRate(errorRate)}`));
    expect(panelText()).not.toContain("Waits on");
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
        badge: "errors",
        isFromKeyboard: true,
      });
    });

    const panel = await screen.findByRole("dialog", { name: "Errors" });
    expect(panel).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");

    expect(tap.store?.getState().kept).toBeUndefined();
  });

  it("keeps nothing for an edge that carries nothing", async () => {
    open();
    act(() => {
      tap.store?.getState().setTrafficFactor(0);
    });
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "edge",
          edgeId: "out",
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
          panelSide: "top",
        },
        isFromKeyboard: true,
      });
    });

    await waitFor(() => {
      expect(tap.store?.getState().kept).toBeUndefined();
    });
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
        badge: "errors",
        isFromKeyboard: false,
      });
    });

    act(() => {
      const state = tap.store?.getState();
      state?.setCamera({ ...state.camera, zoom: state.camera.zoom * 2 });
    });

    expect(tap.store?.getState().kept).toBeUndefined();
  });

  it("closes a kept panel whose mark is gone, so other marks can show theirs", async () => {
    open();
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "badgeGroup",
          nodeId: "api",
          index: 0,
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        },
        badge: "saturated",
        isFromKeyboard: false,
      });
    });

    await waitFor(() => {
      expect(tap.store?.getState().kept).toBeUndefined();
    });
  });
});

/** One store with one replica, so the rule that offers a second replica takes its own mark. */
const oneReplicaStore: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "One store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: 0, y: 0 }, db: { x: 300, y: 0 } },
    },
    workload: {
      rps: 10,
      requestClasses: [
        { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

describe("the kept panel of an issue", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("previews the fix, and stays kept while the preview is open", async () => {
    render(
      <CanvasProviders scene={oneReplicaStore}>
        <CaptureInteraction />
        <StatusBadgeTooltip hostRef={hostRef} />
      </CanvasProviders>,
    );
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "badgeGroup",
          nodeId: "db",
          index: 0,
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        },
        badge: "Data on one replica",
        isFromKeyboard: false,
      });
    });

    await userEvent.click(await screen.findByRole("button", { name: "Preview fix" }));

    expect(await screen.findByRole("button", { name: /^Apply/ })).toBeInTheDocument();
    expect(tap.store?.getState().kept).toBeDefined();
  });

  it.each([
    ["the selection's menu", "expanded", "More actions"],
    ["the control that shows the inspector, where it is closed", "collapsed", "Show the inspector"],
  ])("gives the focus to %s after Apply with the keyboard", async (_where, state, target) => {
    setFocusShown(true);
    render(
      <CanvasProviders scene={oneReplicaStore}>
        <CaptureInteraction />
        <StatusBadgeTooltip hostRef={hostRef} />
        <div data-state={state}>
          <button type="button" data-selection-actions="">
            More actions
          </button>
        </div>
        <button type="button" data-inspector-toggle="">
          Show the inspector
        </button>
      </CanvasProviders>,
    );
    act(() => {
      tap.store?.getState().setKept({
        mark: {
          kind: "badgeGroup",
          nodeId: "db",
          index: 0,
          screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        },
        badge: "Data on one replica",
        isFromKeyboard: true,
      });
    });

    (await screen.findByRole("button", { name: "Preview fix" })).focus();
    await userEvent.keyboard("{Enter}");
    (await screen.findByRole("button", { name: /^Apply/ })).focus();
    await userEvent.keyboard("{Enter}");

    await waitFor(() => {
      expect(tap.store?.getState().kept).toBeUndefined();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: target })).toHaveFocus();
    });
  });
});
