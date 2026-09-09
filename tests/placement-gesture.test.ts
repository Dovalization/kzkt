import { applyCommand } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import { snapPoint } from "@/board/grid";
import { carriedTo, nudgedTo } from "@/board/interaction/carry-nodes";
import { dragTarget, nodeDragCommands } from "@/board/interaction/drag-nodes";
import { NUDGE } from "@/board/interaction/keyboard-controls";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";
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
 * The nudge and the drag share `nodeDragCommands` deliberately. A node pushed
 * with the arrows and one dragged to the same place must land on coordinates
 * that agree, and two implementations of "move by a delta, snapped" is how they
 * stop agreeing.
 */

const GRID = 24;

const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Nudges",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 96, y: 48 }, db: { x: 240, y: 48 } },
});

/** A nudge, assembled exactly as `keyboard-controls` assembles one. */
const nudge = (nodeIds: string[], step: { x: number; y: number }, from = design()) => {
  const target = dragTarget(from);
  const settled = new Map(
    [...target.positions].map(([nodeId, at]) => [nodeId, snapPoint(at, GRID)] as const),
  );

  return nodeDragCommands(
    target,
    nudgedTo(settled, nodeIds, { x: step.x * GRID, y: step.y * GRID }),
    GRID,
  );
};

/** A carry, assembled exactly as `viewport-controls` assembles one. */
const carry = (nodeIds: string[], travel: { x: number; y: number }, from = design()) => {
  const target = dragTarget(from);
  const origins = new Map(
    nodeIds.flatMap((nodeId) => {
      const at = target.positions.get(nodeId);
      return at ? [[nodeId, at] as const] : [];
    }),
  );
  const grabbed = nodeIds[0] ?? "";

  return nodeDragCommands(target, carriedTo({ origins, grabbed }, travel, GRID), GRID);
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
      onlyCommand(carry(["api"], { x: 2 * GRID, y: 3 * GRID })),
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
  const projector = createProjector(DEFAULT_CAMERA, { width: 800, height: 600 });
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

describe("waypoints a move invalidates", () => {
  /*
   * `EdgeRoute.via` states this policy in its own docstring — drop an edge's
   * waypoints when either of its nodes moves, rather than translating them into
   * a route nobody chose — and nothing implemented it, because until auto-layout
   * learned to subdivide a long edge, nothing wrote a `via` for a move to
   * invalidate.
   */
  const routed = (): Design => ({
    ...design(),
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    routes: { "api-db": { via: [{ x: 120, y: 240 }] } },
  });

  const opsOf = (from: Design, nodeIds: string[]) =>
    carry(nodeIds, { x: GRID, y: 0 }, from).map((command) => command.op);

  it("drops them when an endpoint moves", () => {
    expect(opsOf(routed(), ["api"])).toContain("unsetEdgeRoute");
  });

  it("drops them when the other endpoint moves", () => {
    expect(opsOf(routed(), ["db"])).toContain("unsetEdgeRoute");
  });

  it("says nothing about an edge neither end of which moved", () => {
    const third = {
      ...routed(),
      nodes: [...routed().nodes, { id: "cache", component: "cache.redis", replicas: 1 }],
      layout: { ...routed().layout, cache: { x: 400, y: 400 } },
    };

    expect(opsOf(third, ["cache"])).not.toContain("unsetEdgeRoute");
  });

  it("gives up the side of the end that MOVED, and keeps the one that did not", () => {
    /*
     * Reversed 2026-09-08, and the measurement is the reason. Keeping the side
     * was right while a fixed side meant somebody chose it; every edge is born
     * fixed now, so nothing ever aged one out and after a dozen moves half of
     * every end was held to a side the cards had left. Releasing the MOVED
     * card's own ends matches a fully floating board's line length on five of
     * six starters, and cannot flip an edge on a card nobody touched.
     * `docs/evidence/testbeds/stale-sides.ts`
     */
    const fixed = {
      ...routed(),
      routes: {
        "api-db": {
          from: { side: "right" as const },
          to: { side: "left" as const },
          via: [{ x: 120, y: 240 }],
        },
      },
    };

    // `api` is the FROM end, so its side goes and `db`'s stays.
    expect(carry(["api"], { x: GRID, y: 0 }, fixed)).toContainEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { to: { side: "left" } },
    });
  });

  it("clears the whole route when both ends moved together", () => {
    // Neither side is a decision about a layout that still exists.
    const fixed = {
      ...routed(),
      routes: {
        "api-db": { from: { side: "right" as const }, to: { side: "left" as const } },
      },
    };

    expect(carry(["api", "db"], { x: GRID, y: 0 }, fixed)).toContainEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("leaves a drag on a board with no routes exactly as it was", () => {
    // The common case by far, and it must not gain a command it never had.
    expect(opsOf(design(), ["api"])).toEqual(["move"]);
  });

  it("names nothing at all when the move itself is a no-op", () => {
    const commands = carry(["api"], { x: 0, y: 0 }, routed());

    expect(commands).toEqual([]);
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
      fromNode: "api",
      fromPort: "calls",
      fromSide: "right",
      fromScreen: { x: 10, y: 10 },
      toScreen: { x: 10, y: 10 },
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
      kind: "node",
      component: "storage.sql",
      at: { x: 0, y: 0 },
      from: { node: "api", port: "calls", side: "right" },
    });
    store.getState().setPaletteOpen(false);

    expect(store.getState().gesture).toMatchObject({ kind: "node", component: "storage.sql" });
  });

  it("leaves an idle board alone", () => {
    const store = createInteractionStore();
    store.getState().setPaletteOpen(true);
    store.getState().setPaletteOpen(false);

    expect(store.getState().gesture).toEqual({ kind: "idle" });
  });
});

describe("keeping the bends somebody drew", () => {
  /*
   * The two kinds of route want opposite things. A corridor the LAYOUT wrote
   * describes where the nodes were, and once they move it describes nothing; a
   * bend somebody DREW is a decision, and losing it to an unrelated nudge is
   * what stops people tuning anything. So the drop is a preference, off by
   * default because the common case is a design nobody has fixed.
   */
  const routed = (): Design => ({
    ...design(),
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    routes: { "api-db": { via: [{ x: 120, y: 240 }] } },
  });

  const opsOf = (keepsRoutes: boolean) =>
    nodeDragCommands(
      dragTarget(routed()),
      carriedTo(
        { origins: new Map([["api", { x: 96, y: 48 }]]), grabbed: "api" },
        { x: GRID, y: 0 },
        GRID,
      ),
      GRID,
      keepsRoutes,
    ).map((command) => command.op);

  it("drops them by default", () => {
    expect(opsOf(false)).toContain("unsetEdgeRoute");
  });

  it("keeps them when asked to", () => {
    expect(opsOf(true)).toEqual(["move"]);
  });
});
