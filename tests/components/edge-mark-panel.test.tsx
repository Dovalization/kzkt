import { useEffect } from "react";

import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { EdgeOverlayPanel } from "@/components/canvas/edge-panel-overlay";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { DesignStore } from "@/design/store";

/** A call that retries with no timeout, so it takes a mark and has a fix. */
const retried: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Retried",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        { id: "db", componentId: "sql-store", replicas: 2 },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
        {
          id: "out",
          from: { nodeId: "api" },
          to: { nodeId: "db" },
          mode: "async",
          awaited: true,
          fanout: 1,
          retry: { attempts: 3 },
        },
      ],
      layout: { client: { x: 0, y: 0 }, api: { x: 300, y: 0 }, db: { x: 600, y: 0 } },
    },
    workload: {
      rps: 100,
      requestClasses: [
        { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

const tap: { store?: InteractionStore; design?: DesignStore } = {};

function CaptureInteraction() {
  const store = useInteractionStore();
  const design = useDesignStore();

  useEffect(() => {
    tap.store = store;
    tap.design = design;
  }, [store, design]);

  return null;
}

const hostRef = { current: null };
const screenRect = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

const open = () => {
  render(
    <CanvasProviders scene={retried}>
      <CaptureInteraction />
      <EdgeOverlayPanel hostRef={hostRef} />
    </CanvasProviders>,
  );
};

const keep = (badge: "finding" | "awaited") => {
  act(() => {
    tap.store?.getState().setKept({
      mark: { kind: "edgeBadge", edgeId: "out", badge, screen: screenRect, panelSide: "top" },
      isFromKeyboard: false,
    });
  });
};

describe("the panel of a mark on an edge", () => {
  it("says the issue alone, with its fix, where the mark is an issue's", async () => {
    open();

    keep("finding");

    const panel = await screen.findByRole("dialog", { name: "Retries with no timeout" });
    expect(panel).toHaveTextContent("This edge retries and has no timeout");
    expect(screen.getByRole("button", { name: "Preview fix" })).toBeInTheDocument();
    expect(panel).not.toHaveTextContent("Reads");
  });

  it("says the mode alone, with no issue and no fix, where the mark is a mode's", async () => {
    open();

    keep("awaited");

    const panel = await screen.findByRole("dialog");
    expect(panel).toHaveTextContent("Awaited");
    expect(panel).not.toHaveTextContent("Retries with no timeout");
    expect(screen.queryByRole("button", { name: "Preview fix" })).toBeNull();
  });

  it("closes a kept mode panel where the edge changes its mode", async () => {
    open();
    keep("awaited");
    await screen.findByRole("dialog");

    act(() => {
      tap.design
        ?.getState()
        .dispatch({ op: "patchEdge", edgeId: "out", patch: { mode: "sync" } }, "made it a call");
    });

    await waitFor(() => {
      expect(tap.store?.getState().kept).toBeUndefined();
    });
  });
});
