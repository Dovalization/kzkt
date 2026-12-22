import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it, vi } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { buildNodeSelection, createInteractionStore, EMPTY_SELECTION } from "@/board/store";
import { createDesignStore } from "@/design/store";

const SCREEN = { width: 800, height: 600 };

/** A board with one card, both controllers attached, and a spy on what a click would place. */
const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      title: "Gestures",
      nodes: [{ id: "api", componentId: "app-server", replicas: 1 }],
      edges: [],
      layout: { api: { x: -3000, y: -3000 } },
    },
    { rps: 100, requestClasses: [] },
  );
  const onPlaced = vi.fn();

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

  const detachViewport = attachViewportControls({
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
    onPlaced,
    onRefused: () => undefined,
  });
  const detachKeyboard = attachKeyboardControls({
    interaction,
    design,
    components: COMPONENT_REGISTRY,
  });

  const press = (button: number) => {
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: 600, clientY: 500, button, bubbles: true }),
    );
  };
  const escape = () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  };
  const cleanup = () => {
    detachViewport();
    detachKeyboard();
    host.remove();
  };

  return { interaction, onPlaced, press, escape, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

describe("a card in hand", () => {
  it.each([
    ["middle", 1],
    ["right", 2],
  ])("stays in hand on a %s click", (_name, button) => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setGesture({
      kind: "placement",
      component: "app-server",
      at: { x: 600, y: 400 },
      from: undefined,
    });

    board.press(button);

    expect(board.onPlaced).not.toHaveBeenCalled();
    expect(board.interaction.getState().gesture.kind).toBe("placement");
  });

  it("lands on a primary click", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    board.interaction.getState().setGesture({
      kind: "placement",
      component: "app-server",
      at: { x: 600, y: 400 },
      from: undefined,
    });

    board.press(0);

    expect(board.onPlaced).toHaveBeenCalledOnce();
  });
});

describe("Escape during a drag", () => {
  it("puts a new edge back and keeps the selection", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    const selection = buildNodeSelection(["api"]);
    board.interaction.getState().setSelection(selection);
    board.interaction.getState().setGesture({
      kind: "newEdge",
      fromNodeId: "api",
      fromPortName: undefined,
      fromSide: "right",
      startScreenPoint: { x: 400, y: 300 },
      currentScreenPoint: { x: 500, y: 300 },
      candidateNodeId: undefined,
    });

    board.escape();

    expect(board.interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(board.interaction.getState().selection).toBe(selection);
  });

  it("drops a marquee and keeps the selection it started from", () => {
    const board = attach();
    mounted.cleanup = board.cleanup;
    const selection = buildNodeSelection(["api"]);
    board.interaction.getState().setSelection(selection);
    board.interaction.getState().setGesture({
      kind: "marquee",
      startScreenPoint: { x: 100, y: 100 },
      currentScreenPoint: { x: 300, y: 300 },
      base: EMPTY_SELECTION,
    });

    board.escape();

    expect(board.interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(board.interaction.getState().selection).toBe(selection);
  });
});
