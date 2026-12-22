import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import { createEdgeRelease } from "@/board/interaction/edge-release";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

import type { Design } from "kzkt/design/design";

/**
 * An end of an edge, dropped on another card.
 *
 * It drives the release itself against the real store, because the store refuses a command that does
 * not hold and writes only to the console: a wrong patch looked like a drag that did nothing.
 */

const design = (): Design => ({
  title: "Re-point",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
    { id: "cache", componentId: "cache", replicas: 1 },
  ],
  edges: [
    {
      id: "call",
      from: { nodeId: "api", port: "calls" },
      to: { nodeId: "db", port: "query" },
      mode: "sync",
      fanout: 3,
      timeoutMs: 200,
    },
  ],
  layout: {
    client: { x: -600, y: 0 },
    api: { x: 0, y: 0 },
    db: { x: 600, y: 0 },
    cache: { x: 600, y: 480 },
  },
});

const drop = (end: "from" | "to", onto: string) => {
  const store = createDesignStore(design(), buildDefaultWorkload("client"));
  const interaction = createInteractionStore();
  const projector = buildProjector(DEFAULT_CAMERA, { width: 1280, height: 800 });
  const at = design().layout?.[onto];
  if (!at) throw new Error(`${onto} has no place`);
  const screenPoint = projector.project(at);
  const gesture = {
    kind: "edgeEnd" as const,
    edgeId: "call",
    end,
    pinnedEndNodeId: end === "to" ? "api" : "db",
    pinnedEndSide: "right" as const,
    currentScreenPoint: screenPoint,
    candidateNodeId: onto,
  };
  interaction.getState().setGesture(gesture);

  createEdgeRelease({
    design: store,
    interaction,
    components: COMPONENT_REGISTRY,
    buildCurrentProjector: () => projector,
    buildCurrentBoardShowing: () => ({}),
    getSnappedWorldPoint: () => undefined,
    onEdgeReleased: vi.fn(),
  }).releaseEdgeEnd(gesture, screenPoint);
  return store;
};

const readCall = (store: ReturnType<typeof drop>) =>
  store.getState().design.edges.find(({ id }) => id === "call");

describe("an end of an edge, dropped on another card", () => {
  it("points the edge at that card, and keeps what the edge says", () => {
    const [before] = design().edges;

    expect(readCall(drop("to", "cache"))).toEqual({ ...before, to: { nodeId: "cache" } });
    expect(readCall(drop("from", "client"))).toEqual({ ...before, from: { nodeId: "client" } });
  });

  it("is one step to undo", () => {
    const store = drop("to", "cache");
    store.getState().undo();

    expect(store.getState().design).toEqual(design());
  });

  it("writes nothing on the card at the other end, which would be a loop", () => {
    expect(drop("to", "api").getState().design).toEqual(design());
  });

  it("refuses nothing that it sends", () => {
    const refusal = vi.spyOn(console, "error").mockImplementation(() => undefined);
    drop("to", "cache");
    drop("from", "client");

    expect(refusal).not.toHaveBeenCalled();
    refusal.mockRestore();
  });
});
