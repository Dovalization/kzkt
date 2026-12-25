import { COMPONENT_REGISTRY, REGISTRY_VERSION } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { afterEach, describe, expect, it } from "vitest";

import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { buildStatusBadgeGroups, toBadgeGroupCounts } from "@/board/node-badges";
import { getStatusBadgeGroupBounds } from "@/board/node-frame";
import { buildProjector } from "@/board/projection";
import { buildEdgeSelection, buildNodeSelection, createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const SCREEN = { width: 800, height: 600 };

/** An app server whose threads all wait on a slow third party, so it carries marks. */
const DESIGN: Design = {
  title: "A full pool",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 4, params: { concurrency: 8 } },
    {
      id: "pay",
      componentId: "external-api",
      replicas: 1,
      params: { serviceTimeP50Ms: 2000, serviceTimeP99Ms: 4000 },
    },
  ],
  edges: [
    { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
    { id: "out", from: { nodeId: "api" }, to: { nodeId: "pay" }, mode: "sync", fanout: 1 },
  ],
  layout: { client: { x: -3000, y: 0 }, api: { x: 0, y: 0 }, pay: { x: 3000, y: 0 } },
};

const WORKLOAD: WorkloadInput = {
  rps: 500,
  requestClasses: [
    { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
  ],
};

const attach = (edgeMarks: ReadonlyMap<string, readonly EdgeBadgeKind[]> = new Map()) => {
  const interaction = createInteractionStore();
  const design = createDesignStore(DESIGN, WORKLOAD);
  const solution = solve(
    { design: DESIGN, workload: WORKLOAD, registryVersion: REGISTRY_VERSION },
    { components: COMPONENT_REGISTRY },
  );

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
    solution: () => solution,
    edgeBadges: () => edgeMarks,
    nodeFindings: () => new Map(),
    openFooterNodeIds: () => new Set(["api"]),
    onEdgeReleased: () => undefined,
    onBareBoardDoubleClicked: () => undefined,
    onPlaced: () => undefined,
    onRefused: () => undefined,
  });
  const detachKeyboard = attachKeyboardControls({
    interaction,
    design,
    components: COMPONENT_REGISTRY,
  });

  const pressAt = (x: number, y: number) => {
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: x, clientY: y, button: 0, bubbles: true }),
    );
    canvas.dispatchEvent(
      new PointerEvent("pointerup", { clientX: x, clientY: y, button: 0, bubbles: true }),
    );
  };

  /** The centre of the first mark under the app server, on the screen. */
  const markPoint = () => {
    const groups = buildStatusBadgeGroups(solution.nodes["api"]);
    const bounds = getStatusBadgeGroupBounds({ x: 0, y: 0 }, toBadgeGroupCounts(groups), 0);
    const projector = buildProjector(interaction.getState().camera, SCREEN);
    return projector.project({
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    });
  };

  const enter = () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  };

  const cleanup = () => {
    detachViewport();
    detachKeyboard();
    host.remove();
  };

  return { interaction, pressAt, markPoint, enter, cleanup };
};

const mounted: { cleanup?: () => void } = {};
afterEach(() => {
  mounted.cleanup?.();
  delete mounted.cleanup;
});

const open = (edgeMarks?: ReadonlyMap<string, readonly EdgeBadgeKind[]>) => {
  const board = attach(edgeMarks);
  mounted.cleanup = board.cleanup;
  return board;
};

describe("a panel that is kept open", () => {
  it("is kept by a press on a mark, which also selects the node and drags nothing", () => {
    const board = open();
    const mark = board.markPoint();

    board.pressAt(mark.x, mark.y);

    const { kept, selection, gesture } = board.interaction.getState();
    expect(kept?.mark).toMatchObject({ kind: "badgeGroup", nodeId: "api", index: 0 });
    expect(kept?.badge).toBeDefined();
    expect([...selection.nodes]).toEqual(["api"]);
    expect(gesture.kind).toBe("idle");
  });

  it("closes on a press elsewhere on the board", () => {
    const board = open();
    const mark = board.markPoint();
    board.pressAt(mark.x, mark.y);

    board.pressAt(10, 10);

    expect(board.interaction.getState().kept).toBeUndefined();
  });

  it("is the panel of its issue by Enter on an edge that has one", () => {
    const board = open(new Map([["out", ["finding"]]]));
    board.interaction.getState().setSelection(buildEdgeSelection("out"));

    board.enter();

    expect(board.interaction.getState().kept?.mark).toMatchObject({
      kind: "edgeBadge",
      edgeId: "out",
      badge: "finding",
    });
  });

  it("opens by Enter on the selected node, for the keyboard", () => {
    const board = open();
    board.interaction.getState().setSelection(buildNodeSelection(["api"]));

    board.enter();

    expect(board.interaction.getState().kept).toMatchObject({
      mark: { kind: "badgeGroup", nodeId: "api", index: 0 },
      isFromKeyboard: true,
    });
  });
});
