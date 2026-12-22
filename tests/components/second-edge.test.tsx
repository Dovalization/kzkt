import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, describe, expect, it } from "vitest";

import { buildCandidatePorts } from "@/board/edge-slots";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { resolvePositions } from "@/board/layout";
import { buildProjector, DEFAULT_CAMERA, type Point } from "@/board/projection";
import {
  buildEdgeSelection,
  buildNodeSelection,
  createInteractionStore,
  type InteractionStore,
} from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { SecondEdgeOffer } from "@/components/canvas/inspector/second-edge-offer";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { createDesignStore, type DesignStore } from "@/design/store";

import type { CanvasScene } from "@/app/scenes";
import type { ConnectionEnds } from "@/board/interaction/connect-edge";
import type { Design } from "kzkt/design/design";

/**
 * A pull that ends on a node its node already calls selects that edge, and the edge panel offers
 * to draw a second one. A second edge is allowed: the board asks, and does not forbid.
 */

const SCREEN = { width: 800, height: 600 };

const CALLS_STORE: Design = {
  title: "One call",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1, label: "API" },
    { id: "store", componentId: "sql-store", replicas: 1, label: "Store" },
  ],
  edges: [
    { id: "first", from: { nodeId: "api" }, to: { nodeId: "store" }, mode: "sync", fanout: 1 },
  ],
  layout: { api: { x: 0, y: 0 }, store: { x: 400, y: 0 } },
};

const attach = () => {
  const interaction = createInteractionStore();
  interaction.getState().setSelection(buildNodeSelection(["api", "store"]));
  const design = createDesignStore(CALLS_STORE, { rps: 100, requestClasses: [] });

  const host = document.createElement("div");
  Object.defineProperty(host, "clientWidth", { value: SCREEN.width });
  Object.defineProperty(host, "clientHeight", { value: SCREEN.height });
  // jsdom has no pointer capture, and a press asks for it.
  host.setPointerCapture = () => undefined;
  host.releasePointerCapture = () => undefined;
  host.hasPointerCapture = () => false;
  const canvas = document.createElement("canvas");
  host.append(canvas);
  document.body.append(host);

  const detach = attachViewportControls({
    host,
    interaction,
    design,
    components: COMPONENT_REGISTRY,
    solution: () => undefined,
    edgeBadges: () => new Map(),
    nodeFindings: () => new Map(),
    openFooterNodeIds: () => new Set(),
    onEdgeReleased: () => undefined,
    onBareBoardDoubleClicked: () => undefined,
    onPlaced: () => undefined,
    onRefused: () => undefined,
  });

  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const positions = resolvePositions(design.getState().design);

  const fire = (type: string, world: Point) => {
    const { x, y } = projector.project(world);
    canvas.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
    );
  };

  const getDot = (nodeId: string, componentId: string, side: "right" | "left") => {
    const position = positions.get(nodeId);
    if (!position) throw new Error(`${nodeId} should be placed`);
    const dot = buildCandidatePorts(
      (id) =>
        id === nodeId ? { position, component: COMPONENT_REGISTRY.get(componentId) } : undefined,
      nodeId,
    ).find((each) => each.side === side);
    if (!dot) throw new Error(`${side} should be a candidate`);
    return dot.point;
  };

  const pull = (from: Point, toNodeId: string) => {
    const target = positions.get(toNodeId);
    if (!target) throw new Error(`${toNodeId} should be placed`);
    fire("pointerdown", from);
    fire("pointermove", { x: (from.x + target.x) / 2, y: (from.y + target.y) / 2 });
    fire("pointermove", target);
    fire("pointerup", target);
  };

  const cleanup = () => {
    detach();
    host.remove();
  };

  return { interaction, design, getDot, pull, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

describe("a pull onto a node that its node already calls", () => {
  it("selects the edge already there, draws nothing, and offers a second", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;

    board.pull(board.getDot("api", "app-server", "right"), "store");

    expect(board.design.getState().design.edges.map((edge) => edge.id)).toEqual(["first"]);
    expect([...board.interaction.getState().selection.edges]).toEqual(["first"]);
    expect(board.interaction.getState().secondEdgeOffer).toMatchObject({
      edgeId: "first",
      ends: { from: { node: "api" }, to: { node: "store" } },
    });
  });

  it("connects as usual the other way round, because that is another call", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;

    board.pull(board.getDot("store", "sql-store", "left"), "api");

    const edges = board.design.getState().design.edges;
    expect(edges).toHaveLength(2);
    expect(edges[1]).toMatchObject({ from: { nodeId: "store" }, to: { nodeId: "api" } });
    expect(board.interaction.getState().secondEdgeOffer).toBeUndefined();
  });
});

describe("the offer in the store", () => {
  const ENDS: ConnectionEnds = {
    from: { node: "api", port: undefined },
    to: { node: "store", port: undefined, side: undefined, slot: undefined },
  };

  it("stays while the edge is the selection, and goes with any other selection", () => {
    const interaction = createInteractionStore();
    interaction.getState().offerSecondEdge("first", ENDS);

    interaction.getState().setSelection(buildEdgeSelection("first"));
    expect(interaction.getState().secondEdgeOffer?.edgeId).toBe("first");

    interaction.getState().setSelection(buildNodeSelection(["api"]));
    expect(interaction.getState().secondEdgeOffer).toBeUndefined();
  });
});

describe("the offer on the edge panel", () => {
  const scene: CanvasScene = {
    name: "design",
    design: { id: "design-id", design: CALLS_STORE, workload: buildDefaultWorkload("api") },
  };

  const mount = () => {
    const held: { store?: InteractionStore; design?: DesignStore } = {};
    function Capture() {
      held.store = useInteractionStore();
      held.design = useDesignStore();
      return null;
    }
    render(
      <CanvasProviders scene={scene}>
        <Capture />
        <SecondEdgeOffer edgeId="first" />
      </CanvasProviders>,
    );
    const { store, design } = held;
    if (!store || !design) throw new Error("the providers should hold both stores");
    return { store, design };
  };

  it("says nothing when no pull asked", () => {
    mount();

    expect(screen.queryByRole("button", { name: "Add a second edge" })).toBeNull();
  });

  it("says the nodes are already connected, and draws the second edge on a click", async () => {
    const { store, design } = mount();
    store.getState().offerSecondEdge("first", {
      from: { node: "api", port: undefined },
      to: { node: "store", port: undefined, side: undefined, slot: undefined },
    });

    expect(await screen.findByRole("status")).toHaveTextContent("Already connected.");
    await userEvent.click(screen.getByRole("button", { name: "Add a second edge" }));

    const [selected] = store.getState().selection.edges;
    expect(selected).toBeDefined();
    expect(selected).not.toBe("first");
    const second = design.getState().design.edges.find((edge) => edge.id === selected);
    expect(second).toMatchObject({ from: { nodeId: "api" }, to: { nodeId: "store" } });
    expect(store.getState().secondEdgeOffer).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Add a second edge" })).toBeNull();
  });
});
