import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { buildCandidatePorts } from "@/board/edge-slots";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { resolvePositions } from "@/board/layout";
import { buildStepperLayout } from "@/board/node-geometry";
import { buildProjector, DEFAULT_CAMERA, type Point } from "@/board/projection";
import {
  buildGroupSelection,
  buildNodeSelection,
  createInteractionStore,
  type Selection,
} from "@/board/store";
import { createDesignStore } from "@/design/store";

const SCREEN = { width: 800, height: 600 };

/**
 * A press with no pointer movement before it, so nothing is hovered: what a touch pointer sends,
 * and what an agent that sends no hover sends.
 */
const attach = (zoom: number, selection: Selection) => {
  const interaction = createInteractionStore();
  interaction.getState().setCamera({ ...DEFAULT_CAMERA, zoom });
  interaction.getState().setSelection(selection);
  const design = createDesignStore(
    {
      title: "Two cards in a group",
      nodes: [
        { id: "api", componentId: "app-server", replicas: 1 },
        { id: "store", componentId: "sql-store", replicas: 1 },
      ],
      edges: [],
      groups: [{ id: "tier", label: "Tier", tags: [], childIds: ["api", "store"] }],
      layout: { api: { x: 0, y: 0 }, store: { x: 400, y: 0 } },
    },
    { rps: 100, requestClasses: [] },
  );

  const host = document.createElement("div");
  Object.defineProperty(host, "clientWidth", { value: SCREEN.width });
  Object.defineProperty(host, "clientHeight", { value: SCREEN.height });
  // jsdom has no pointer capture, and a press asks for it.
  host.setPointerCapture = () => undefined;
  host.releasePointerCapture = () => undefined;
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

  const projector = buildProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);
  const apiPosition = resolvePositions(design.getState().design).get("api");
  if (!apiPosition) throw new Error("api should be placed");

  const pressAt = (world: Point) => {
    const { x, y } = projector.project(world);
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: x, clientY: y, button: 0, bubbles: true }),
    );
  };

  const getApiDot = (side: "right" | "left") => {
    const dot = buildCandidatePorts(
      (id) =>
        id === "api"
          ? { position: apiPosition, component: COMPONENT_REGISTRY.get("app-server") }
          : undefined,
      "api",
    ).find((each) => each.side === side);
    if (!dot) throw new Error(`${side} should be a candidate`);
    return dot.point;
  };

  const cleanup = () => {
    detach();
    host.remove();
  };

  return { interaction, design, apiPosition, pressAt, getApiDot, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

describe("a press on a selected card's dot, two zoom-out clicks from 1", () => {
  it("starts an edge rather than a marquee", () => {
    const board = attach(0.64, buildNodeSelection(["api"]));
    mounted.cleanup = board.cleanup;

    board.pressAt(board.getApiDot("right"));

    expect(board.interaction.getState().gesture).toMatchObject({
      kind: "newEdge",
      fromNodeId: "api",
      fromSide: "right",
    });
  });
});

describe("a press on a card that a selected group draws selected", () => {
  it("starts an edge from a dot pressed just inside the card", () => {
    const board = attach(1, buildGroupSelection("tier"));
    mounted.cleanup = board.cleanup;
    const dot = board.getApiDot("right");

    board.pressAt({ x: dot.x - 4, y: dot.y });

    expect(board.interaction.getState().gesture).toMatchObject({
      kind: "newEdge",
      fromNodeId: "api",
    });
  });

  it("steps the replicas from the plate it draws", () => {
    const board = attach(1, buildGroupSelection("tier"));
    mounted.cleanup = board.cleanup;
    const { plus } = buildStepperLayout(board.apiPosition);

    board.pressAt({ x: (plus.minX + plus.maxX) / 2, y: (plus.minY + plus.maxY) / 2 });

    const api = board.design.getState().design.nodes.find((node) => node.id === "api");
    expect(api?.replicas).toBe(2);
  });
});
