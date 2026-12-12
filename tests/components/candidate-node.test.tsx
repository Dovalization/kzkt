import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { afterEach, describe, expect, it } from "vitest";

import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { createInteractionStore, type Gesture, getCandidateNode } from "@/board/store";
import { createDesignStore } from "@/design/store";

/**
 * The node offering its ports lives inside the line that is in the air, so it ends with that line.
 *
 * It was a field of its own beside the gesture, and three setters ended a gesture while only one
 * of them cleared it. Changing mode or closing the palette with an edge in the air left a node
 * holding its ports, and the next placement drew that node's ports and refused a splice onto
 * the edge leaving it.
 *
 * The default camera draws one world unit as one pixel, centred on the host, so the screen point
 * of a world point is `(400 + x, 300 - y)`.
 */

/** `api` and `store`, 300 apart. A card is 192 wide, so `store` covers x from 204 to 396. */
const attach = () => {
  const interaction = createInteractionStore();
  const design = createDesignStore(
    {
      schema: "sdc/design@1",
      title: "Two cards",
      nodes: [
        { id: "api", component: "compute.app_server", replicas: 1 },
        { id: "store", component: "storage.sql", replicas: 1 },
      ],
      edges: [],
      layout: { api: { x: 0, y: 0 }, store: { x: 300, y: 0 } },
    },
    { rps: 100, segments: [] },
  );

  const host = document.createElement("div");
  Object.defineProperty(host, "clientWidth", { value: 800 });
  Object.defineProperty(host, "clientHeight", { value: 600 });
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
    onEdgeReleased: () => undefined,
    onBareBoardDoubleClicked: () => undefined,
    onPlaced: () => undefined,
    onRefused: () => undefined,
  });

  /** Moves the pointer to a world point on the board's surface. */
  const moveTo = (worldX: number) => {
    canvas.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 400 + worldX, clientY: 300, bubbles: true }),
    );
  };

  const cleanup = () => {
    detach();
    host.remove();
  };

  return { interaction, moveTo, cleanup };
};

const NEW_EDGE_FROM_API: Gesture = {
  kind: "newEdge",
  fromNodeId: "api",
  fromPortName: undefined,
  fromSide: "right",
  startScreenPoint: { x: 400, y: 300 },
  currentScreenPoint: { x: 400, y: 300 },
  candidateNodeId: undefined,
};

const candidate = (interaction: ReturnType<typeof createInteractionStore>) =>
  getCandidateNode(interaction.getState().gesture);

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => {
    cleanup();
  });
});

const attached = () => {
  const board = attach();
  cleanups.push(board.cleanup);
  return board;
};

describe("a move with a line in the air", () => {
  it("writes the card under the pointer into the gesture", () => {
    const { interaction, moveTo } = attached();
    interaction.getState().setGesture(NEW_EDGE_FROM_API);

    moveTo(300);

    expect(candidate(interaction)).toBe("store");
  });

  it("keeps the card that held the ports past the distance that would win them", () => {
    const held = attached();
    held.interaction.getState().setGesture(NEW_EDGE_FROM_API);
    held.moveTo(300);
    held.moveTo(110);

    const fresh = attached();
    fresh.interaction.getState().setGesture(NEW_EDGE_FROM_API);
    fresh.moveTo(110);

    expect(candidate(held.interaction)).toBe("store");
    expect(candidate(fresh.interaction)).toBeUndefined();
  });
});

describe("a line that ends", () => {
  const holding = () => {
    const board = attached();
    board.interaction.getState().setGesture(NEW_EDGE_FROM_API);
    board.moveTo(300);
    expect(candidate(board.interaction)).toBe("store");
    return board.interaction;
  };

  it.each([
    ["a change of mode", (store: ReturnType<typeof holding>) => store.getState().setMode("edit")],
    [
      "the palette closing",
      (store: ReturnType<typeof holding>) => {
        store.getState().setPaletteOpen(true);
        store.getState().setPaletteOpen(false);
      },
    ],
    [
      "the gesture going idle",
      (store: ReturnType<typeof holding>) => store.getState().setGesture({ kind: "idle" }),
    ],
  ])("leaves no node offering its ports after %s", (_name, end) => {
    const interaction = holding();

    end(interaction);
    interaction.getState().setGesture({
      kind: "placement",
      component: "compute.app_server",
      at: { x: 0, y: -400 },
      from: undefined,
    });

    expect(candidate(interaction)).toBeUndefined();
  });
});
