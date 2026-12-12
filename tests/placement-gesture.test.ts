import { applyCommand } from "kzkt/design/commands";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { snapPoint } from "@/board/grid";
import { NUDGE } from "@/board/interaction/keyboard-controls";
import { buildLandingPositions, buildNudgedPositions } from "@/board/interaction/move-landing";
import { buildMoveDesign, planNodeMove } from "@/board/interaction/move-nodes";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { createInteractionStore } from "@/board/store";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Nudging, which is a drag with a delta of exactly one grid cell.
 *
 * The keys themselves are `window` plumbing and the suite runs with no DOM, so
 * the decisions are pure and tested here while the wiring is not — the same
 * split `keyboard-deletion.test.ts` makes, and for the same reason: what can go
 * wrong is the arithmetic and the snapping, not the listener.
 *
 * The nudge and the drag share `planNodeMove` deliberately. A node pushed
 * with the arrows and one dragged to the same place must land on coordinates
 * that agree, and two implementations of "move by a delta, snapped" is how they
 * stop agreeing.
 */

const GRID = 24;

const design = (): Design => ({
  title: "Nudges",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 96, y: 48 }, db: { x: 240, y: 48 } },
});

/** A nudge, assembled exactly as `keyboard-controls` assembles one. */
const nudge = (nodeIds: string[], step: { x: number; y: number }, from = design()) => {
  const target = buildMoveDesign(from);
  const settled = new Map(
    [...target.positions].map(([nodeId, at]) => [nodeId, snapPoint(at, GRID)] as const),
  );

  return planNodeMove(
    target,
    buildNudgedPositions(settled, nodeIds, { x: step.x * GRID, y: step.y * GRID }),
    GRID,
    COMPONENT_REGISTRY,
  );
};

/** A carry, assembled exactly as `viewport-controls` assembles one. */
const planMoveBy = (nodeIds: string[], travel: { x: number; y: number }, from = design()) => {
  const target = buildMoveDesign(from);
  const origins = new Map(
    nodeIds.flatMap((nodeId) => {
      const at = target.positions.get(nodeId);
      return at ? [[nodeId, at] as const] : [];
    }),
  );
  const grabbed = nodeIds[0] ?? "";

  return planNodeMove(
    target,
    buildLandingPositions({ origins, grabbed }, travel, GRID),
    GRID,
    COMPONENT_REGISTRY,
  );
};

/** The one command a nudge of one node produces, or a failure that names itself. */
const onlyCommand = (commands: readonly Command[]): Command => {
  const [command] = commands;
  if (!command) throw new Error("a nudge of one node should produce one command");
  return command;
};

/** The delta a key names, or a failure that names itself. */
const forKey = (key: string): { x: number; y: number } => {
  const step = NUDGE[key];
  if (!step) throw new Error(`${key} should name a direction`);
  return step;
};

describe("nudging a selection", () => {
  it("moves one node by exactly one grid step", () => {
    const after = applyCommand(design(), onlyCommand(nudge(["api"], { x: 1, y: 0 }))).design;

    expect(after.layout?.api).toMatchObject({ x: 96 + GRID, y: 48 });
  });

  it("moves every selected node by the same delta", () => {
    const commands = nudge(["api", "db"], { x: 0, y: -1 });
    const after = commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    expect(after.layout?.api).toMatchObject({ x: 96, y: 48 - GRID });
    expect(after.layout?.db).toMatchObject({ x: 240, y: 48 - GRID });
  });

  it("names nothing for a selection that is empty", () => {
    expect(nudge([], { x: 1, y: 0 })).toEqual([]);
  });

  it("lands where a drag of the same delta lands", () => {
    // The claim the shared function exists for. A node pushed by the arrows and
    // one dragged to the same place must not end up a fraction of a cell apart.
    const pushed = applyCommand(design(), onlyCommand(nudge(["api"], { x: 2, y: 3 }))).design;
    const dragged = applyCommand(
      design(),
      onlyCommand(planMoveBy(["api"], { x: 2 * GRID, y: 3 * GRID })),
    ).design;

    expect(pushed.layout?.api).toEqual(dragged.layout?.api);
  });

  it("keeps the position on the grid when the design's own is not", () => {
    // A design authored off-grid is legal — `layout` is a sidecar anybody can
    // write — and a nudge snaps rather than carrying the offset along forever.
    const offGrid = { ...design(), layout: { api: { x: 100, y: 50 } } };
    const after = applyCommand(
      offGrid,
      onlyCommand(nudge(["api"], { x: 1, y: 0 }, offGrid)),
    ).design;

    expect(after.layout?.api?.x).toBe(120);
    expect(after.layout?.api?.y).toBe(48);
  });
});

describe("which way an arrow points", () => {
  /*
   * The one thing a delta test cannot catch, and the one that shipped broken:
   * the sign. `projection.ts` maps world `y` to `centerY - …`, so the board's
   * axis runs the maths way and a screen-space habit writes both keys inverted.
   *
   * Asserted through the PROJECTOR rather than against a constant, so it stays
   * true if the camera's convention ever changes — what is being fixed is that
   * pressing up moves the node up the screen, not that a number is positive.
   */
  const projector = buildProjector(DEFAULT_CAMERA, { width: 800, height: 600 });
  const screenY = (delta: { x: number; y: number }) =>
    projector.project({ x: delta.x * GRID, y: delta.y * GRID }).y;

  it("sends a node up the screen for ArrowUp", () => {
    expect(screenY(forKey("ArrowUp"))).toBeLessThan(screenY({ x: 0, y: 0 }));
  });

  it("sends a node down the screen for ArrowDown", () => {
    expect(screenY(forKey("ArrowDown"))).toBeGreaterThan(screenY({ x: 0, y: 0 }));
  });

  it("sends a node right for ArrowRight, and left for ArrowLeft", () => {
    const screenX = (delta: { x: number; y: number }) =>
      projector.project({ x: delta.x * GRID, y: delta.y * GRID }).x;

    expect(screenX(forKey("ArrowRight"))).toBeGreaterThan(screenX({ x: 0, y: 0 }));
    expect(screenX(forKey("ArrowLeft"))).toBeLessThan(screenX({ x: 0, y: 0 }));
  });
});

describe("what a move does to a route", () => {
  /*
   * ADR-039's sentence, for the one edit that triggers it: the board chooses again
   * for its own ends on the card that moved, and nothing else changes. A fixed port stays, the
   * far end stays, a bend stays — and moves with the pair when both cards move.
   */
  const routed = (route: NonNullable<Design["routes"]>[string]): Design => ({
    ...design(),
    edges: [
      { id: "api-db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
    ],
    routes: { "api-db": route },
  });
  const bend = [{ x: 120, y: 240 }];
  const applied = (start: Design, commands: readonly Command[]): Design =>
    commands.reduce((document, command) => applyCommand(document, command).design, start);
  const routeAfter = (start: Design, commands: readonly Command[]) =>
    applied(start, commands).routes?.["api-db"];

  it("chooses again for the board's end on the card that moved, and writes it down", () => {
    // `api` lands directly below `db`, whose end stays on its bottom.
    const start = routed({ from: { side: "right" }, to: { side: "bottom" } });

    expect(routeAfter(start, planMoveBy(["api"], { x: GRID * 6, y: -GRID * 12 }, start))).toEqual({
      from: { side: "top" },
      to: { side: "bottom" },
    });
  });

  it("holds the side it wrote when the other card moves next", () => {
    /*
     * Phase 52's browser check, F2. The move deleted the side, so the end floated, and
     * the next move of the OTHER card chose it again — which E2 rules out.
     */
    const start = routed({ from: { side: "right" }, to: { side: "left" } });
    const afterApi = applied(start, planMoveBy(["api"], { x: 0, y: -GRID * 12 }, start));
    const written = afterApi.routes?.["api-db"]?.from;
    const afterDb = applied(afterApi, planMoveBy(["db"], { x: -GRID * 20, y: 0 }, afterApi));

    expect(written).toEqual({ side: expect.any(String) });
    expect(afterDb.routes?.["api-db"]?.from).toEqual(written);
  });

  it("keeps a port the user chose on the card that moved", () => {
    const fixedDesign = routed({ from: { side: "right", slot: 0 }, to: { side: "left" } });

    expect(
      planMoveBy(["api"], { x: GRID, y: 0 }, fixedDesign).map((command) => command.op),
    ).toEqual(["move"]);
  });

  it("keeps the far end whatever it is", () => {
    const start = routed({ from: { side: "right", slot: 1 }, to: { side: "left" } });

    expect(routeAfter(start, planMoveBy(["db"], { x: GRID, y: GRID * 12 }, start))?.from).toEqual({
      side: "right",
      slot: 1,
    });
  });

  it("keeps a bend when one card moves", () => {
    const start = routed({ from: { side: "right" }, to: { side: "left" }, waypoints: bend });

    expect(
      routeAfter(start, planMoveBy(["api"], { x: 0, y: -GRID * 12 }, start))?.waypoints,
    ).toEqual(bend);
  });

  const moveEach = (landing: Record<string, { x: number; y: number }>, from: Design) =>
    planNodeMove(buildMoveDesign(from), new Map(Object.entries(landing)), GRID, COMPONENT_REGISTRY);

  it("chooses the board's ends on both cards again when they move by different amounts", () => {
    // An align, a distribute or the room a splice makes. `api` lands directly below `db`.
    const start = routed({ from: { side: "right" }, to: { side: "left" } });
    const moved = moveEach({ api: { x: 240, y: -240 }, db: { x: 240, y: 96 } }, start);

    expect(routeAfter(start, moved)).toEqual({ from: { side: "top" }, to: { side: "bottom" } });
  });

  it("leaves a bend where it was put when the two cards move by different amounts", () => {
    const start = routed({ from: { side: "right" }, to: { side: "left" }, waypoints: bend });
    const moved = moveEach({ api: { x: 96, y: -240 }, db: { x: 240, y: 96 } }, start);

    expect(routeAfter(start, moved)?.waypoints).toEqual(bend);
  });

  it("writes nothing for a card whose landing snaps back to where it is", () => {
    // An align asks for positions off the grid, and a few units is no move at all.
    expect(moveEach({ api: { x: 101, y: 50 } }, design())).toEqual([]);
  });

  const unrouted: Design = {
    ...design(),
    edges: [
      { id: "api-db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
    ],
  };

  it("writes the board's side for an end with no entry on the card that moved", () => {
    // A starter's edges have no entry. F8: they floated until something wrote them.
    expect(routeAfter(unrouted, planMoveBy(["api"], { x: 0, y: -GRID * 12 }, unrouted))).toEqual({
      from: { side: expect.any(String) },
    });
  });

  it("writes both sides of a pair moved as one when it had no entry", () => {
    expect(routeAfter(unrouted, planMoveBy(["api", "db"], { x: GRID, y: 0 }, unrouted))).toEqual({
      from: { side: "right" },
      to: { side: "left" },
    });
  });

  it("carries a bend with the pair when both cards move together", () => {
    const moved = planMoveBy(
      ["api", "db"],
      { x: GRID, y: 0 },
      routed({ from: { side: "right" }, to: { side: "left" }, waypoints: bend }),
    );

    expect(moved).toContainEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: {
        from: { side: "right" },
        to: { side: "left" },
        waypoints: [{ x: 120 + GRID, y: 240 }],
      },
    });
  });

  it("says nothing about a pair that moves together with no bend", () => {
    const moved = planMoveBy(
      ["api", "db"],
      { x: GRID, y: 0 },
      routed({ from: { side: "right" }, to: { side: "left" } }),
    );

    expect(moved.map((command) => command.op)).toEqual(["move", "move"]);
  });

  it("says nothing about an edge neither end of which moved", () => {
    const third = {
      ...routed({ waypoints: bend }),
      nodes: [...design().nodes, { id: "cache", componentId: "cache", replicas: 1 }],
      layout: { ...design().layout, cache: { x: 400, y: 400 } },
    };

    expect(planMoveBy(["cache"], { x: GRID, y: 0 }, third).map((command) => command.op)).toEqual([
      "move",
    ]);
  });

  it("leaves a drag on a board with no edges exactly as it was", () => {
    // No line touches the card, so there is nothing to write.
    expect(planMoveBy(["api"], { x: GRID, y: 0 }, design()).map((command) => command.op)).toEqual([
      "move",
    ]);
  });

  it("names nothing at all when the move itself is a no-op", () => {
    expect(planMoveBy(["api"], { x: 0, y: 0 }, routed({ waypoints: bend }))).toEqual([]);
  });
});

describe("dismissing the palette", () => {
  /*
   * An edge pulled into empty space opens the palette and stays drawn while it
   * waits for an answer. Every way of closing the palette without giving one is
   * an abandonment, and the edge has to go with it — a dangling connection is a
   * state nothing else in the app can produce.
   *
   * Against the STORE rather than the dialog, because the palette closes three
   * ways and only two of them go through `onOpenChange`: Escape, a click
   * outside, and the ⌘⇧P toggle. The setter is the one place all three meet.
   */
  const pulling = () => {
    const store = createInteractionStore();
    store.getState().setGesture({
      kind: "newEdge",
      fromNodeId: "api",
      fromPortName: "calls",
      fromSide: "right",
      startScreenPoint: { x: 10, y: 10 },
      currentScreenPoint: { x: 10, y: 10 },
      candidateNodeId: undefined,
    });
    store.getState().setPaletteOpen(true);
    return store;
  };

  it("abandons the edge the palette was opened for", () => {
    const store = pulling();
    store.getState().setPaletteOpen(false);

    expect(store.getState().gesture).toEqual({ kind: "idle" });
  });

  it("keeps a component that has already been taken", () => {
    // Choosing a row sets `placing` and THEN closes the palette. That is the
    // one dismissal that is not an abandonment.
    const store = pulling();
    store.getState().setGesture({
      kind: "placement",
      component: "sql-store",
      at: { x: 0, y: 0 },
      from: { nodeId: "api", port: "calls", side: "right" },
    });
    store.getState().setPaletteOpen(false);

    expect(store.getState().gesture).toMatchObject({ kind: "placement", component: "sql-store" });
  });

  it("leaves an idle board alone", () => {
    const store = createInteractionStore();
    store.getState().setPaletteOpen(true);
    store.getState().setPaletteOpen(false);

    expect(store.getState().gesture).toEqual({ kind: "idle" });
  });
});
