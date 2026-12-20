import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

import type { LinkedSubject } from "@/board/subject-links";

/**
 * The state behind a name in the frame that points at the board: which subject is linked, and a
 * request to bring one into view. Neither is `hovered`, and neither moves the camera by itself.
 */

const orders: LinkedSubject = { kind: "node", nodeId: "orders" };
const ledger: LinkedSubject = { kind: "node", nodeId: "ledger" };
const ordersToLedger: LinkedSubject = { kind: "edge", edgeId: "orders-ledger" };

describe("the linked subject", () => {
  it("starts with none, and holds the one that is set", () => {
    const interaction = createInteractionStore();
    expect(interaction.getState().linked).toBeUndefined();

    interaction.getState().setLinked(orders);

    expect(interaction.getState().linked).toEqual(orders);
  });

  it("holds an edge as well as a node", () => {
    const interaction = createInteractionStore();

    interaction.getState().setLinked(ordersToLedger);

    expect(interaction.getState().linked).toEqual(ordersToLedger);
  });

  it("clears when the subject that is linked asks to clear", () => {
    const interaction = createInteractionStore();
    interaction.getState().setLinked(orders);

    interaction.getState().clearLinked({ kind: "node", nodeId: "orders" });

    expect(interaction.getState().linked).toBeUndefined();
  });

  it("does not clear for a subject that is not the linked one, so a late blur keeps the new link", () => {
    const interaction = createInteractionStore();
    interaction.getState().setLinked(orders);
    interaction.getState().setLinked(ledger);

    interaction.getState().clearLinked(orders);

    expect(interaction.getState().linked).toEqual(ledger);
  });

  it("does not take a node for an edge that has the same id", () => {
    const interaction = createInteractionStore();
    interaction.getState().setLinked({ kind: "node", nodeId: "same" });

    interaction.getState().clearLinked({ kind: "edge", edgeId: "same" });

    expect(interaction.getState().linked).toEqual({ kind: "node", nodeId: "same" });
  });

  it("is not the hovered mark, and does not move the camera", () => {
    const interaction = createInteractionStore();
    const cameraBefore = interaction.getState().camera;

    interaction.getState().setLinked(orders);

    expect(interaction.getState().hovered).toBeUndefined();
    expect(interaction.getState().camera).toBe(cameraBefore);
  });
});

describe("a request to reveal a subject", () => {
  it("starts with no subject and a count of zero", () => {
    const interaction = createInteractionStore();

    expect(interaction.getState().revealRequest).toEqual({ subject: undefined, count: 0 });
  });

  it("names the subject, and counts each request, so two clicks on one name are two requests", () => {
    const interaction = createInteractionStore();

    interaction.getState().requestReveal(orders);
    const first = interaction.getState().revealRequest;
    interaction.getState().requestReveal(orders);
    const second = interaction.getState().revealRequest;

    expect(first).toEqual({ subject: orders, count: 1 });
    expect(second).toEqual({ subject: orders, count: 2 });
    expect(second).not.toBe(first);
  });

  it("does not move the camera by itself: the board answers it", () => {
    const interaction = createInteractionStore();
    const cameraBefore = interaction.getState().camera;

    interaction.getState().requestReveal(ordersToLedger);

    expect(interaction.getState().camera).toBe(cameraBefore);
  });
});

const SCREEN = { width: 800, height: 600 };

const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      title: "Two cards",
      nodes: [
        { id: "orders", componentId: "app-server", replicas: 1 },
        { id: "ledger", componentId: "sql-store", replicas: 1 },
      ],
      edges: [],
      layout: { orders: { x: 0, y: 0 }, ledger: { x: 400, y: 0 } },
    },
    { rps: 100, requestClasses: [] },
  );
  const host = document.createElement("div");
  Object.defineProperty(host, "clientWidth", { value: SCREEN.width });
  Object.defineProperty(host, "clientHeight", { value: SCREEN.height });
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
  const cleanup = () => {
    detach();
    host.remove();
  };

  return { interaction, canvas, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

describe("a gesture on the board", () => {
  it("clears the link when it starts, because the marker is anchored to where the board was", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setLinked(orders);
    board.interaction.getState().setGesture({ kind: "pan", lastScreenPoint: { x: 10, y: 10 } });

    board.canvas.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 20, clientY: 20, bubbles: true }),
    );

    expect(board.interaction.getState().linked).toBeUndefined();
  });

  it("keeps the link while the pointer only moves over the board", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setLinked(orders);

    board.canvas.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 20, clientY: 20, bubbles: true }),
    );

    expect(board.interaction.getState().linked).toEqual(orders);
  });
});
