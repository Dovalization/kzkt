import { applyCommands } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import { arrangeByFlow } from "@/board/arrange";
import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
import { arrangeCommands } from "@/board/interaction/arrange-commands";
import { resolvePositions } from "@/board/layout";

import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * What an arrange does to the routes it did not write.
 *
 * The rule under test is an asymmetry: an edge with both ends in the selection
 * loses its whole route, and an edge with one end in it loses only that end's
 * pin and the bend. The other end's pin is a decision about a card the arrange
 * never touched, and clearing it would be the arrange undoing a fixed side for no
 * reason the user can see.
 */

const layout = {
  a: { x: 0, y: 0 },
  b: { x: 100, y: 40 },
  c: { x: 300, y: 90 },
  d: { x: 600, y: 90 },
};
const positions = new Map(Object.entries(layout));

/** A chain a → b → c → d, with whatever routes the case needs. */
const design = (routes: Record<string, EdgeRoute>): Design => ({
  schema: "sdc/design@1",
  title: "Arranging",
  nodes: [
    { id: "a", component: "client.browser", replicas: 1 },
    { id: "b", component: "compute.app_server", replicas: 1 },
    { id: "c", component: "storage.sql", replicas: 1 },
    { id: "d", component: "storage.sql", replicas: 1 },
  ],
  edges: [
    { id: "ab", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 },
    { id: "bc", from: { node: "b" }, to: { node: "c" }, mode: "sync", fanout: 1 },
    { id: "cd", from: { node: "c" }, to: { node: "d" }, mode: "sync", fanout: 1 },
    // Spans three columns, so an arrange of all four writes it a corridor.
    { id: "ad", from: { node: "a" }, to: { node: "d" }, mode: "sync", fanout: 1 },
  ],
  layout,
  routes,
});

const routeCommands = (of: Design, nodeIds: readonly string[]): Command[] =>
  arrangeCommands(of, positions, nodeIds, GRID_STEP).filter(
    (command) => command.op === "setEdgeRoute" || command.op === "unsetEdgeRoute",
  );

const bend = [{ x: 24, y: 48 }];

describe("an edge with both ends in the selection", () => {
  it("loses its whole route, fixes and bend together", () => {
    const fixed = design({ ab: { from: { side: "top" }, to: { side: "left" }, via: bend } });

    expect(routeCommands(fixed, ["a", "b"])).toEqual([{ op: "unsetEdgeRoute", edgeId: "ab" }]);
  });

  it("gets no command when it had no route to lose", () => {
    expect(routeCommands(design({}), ["a", "b"])).toEqual([]);
  });
});

describe("an edge crossing the selection's boundary", () => {
  it("loses the fixed side on the end INSIDE, and keeps the one outside", () => {
    // `b` is arranged and `c` is not: the start moved and the end did not.
    const fixed = design({ bc: { from: { side: "top" }, to: { side: "left" } } });

    expect(routeCommands(fixed, ["a", "b"])).toEqual([
      { op: "setEdgeRoute", edgeId: "bc", route: { to: { side: "left" } } },
    ]);
  });

  it("finds the inside end whichever end it is", () => {
    // The mirror: `b` is arranged and `a` is not, so the END is what moved.
    const fixed = design({ ab: { from: { side: "top" }, to: { side: "left" } } });

    expect(routeCommands(fixed, ["b", "c"])).toEqual([
      { op: "setEdgeRoute", edgeId: "ab", route: { from: { side: "top" } } },
    ]);
  });

  it("drops the bend, because it names where the moved card was", () => {
    const bent = design({ bc: { to: { side: "left" }, via: bend } });

    expect(routeCommands(bent, ["a", "b"])).toEqual([
      { op: "setEdgeRoute", edgeId: "bc", route: { to: { side: "left" } } },
    ]);
  });

  it("removes the route entirely once the inside pin was all there was", () => {
    const fixed = design({ bc: { from: { side: "top" } } });

    expect(routeCommands(fixed, ["a", "b"])).toEqual([{ op: "unsetEdgeRoute", edgeId: "bc" }]);
  });

  it("gets no command when only the outside end was fixed", () => {
    // The fixed side it would keep is the only thing there, so there is nothing to
    // write — and a `setEdgeRoute` restating it is a history entry for no change.
    const fixed = design({ bc: { to: { side: "left" } } });

    expect(routeCommands(fixed, ["a", "b"])).toEqual([]);
  });
});

describe("an edge with neither end in the selection", () => {
  it("is not touched, however it was fixed", () => {
    const fixed = design({ cd: { from: { side: "top" }, to: { side: "left" }, via: bend } });

    expect(routeCommands(fixed, ["a", "b"])).toEqual([]);
  });
});

describe("a selection the arrange cannot lay out", () => {
  it("clears nothing, because it moved nothing", () => {
    const fixed = design({
      ab: { from: { side: "top" } },
      bc: { from: { side: "top" }, via: bend },
    });

    expect(arrangeCommands(fixed, positions, ["b"], GRID_STEP)).toEqual([]);
  });
});

/**
 * The answer the layout computed is the answer that gets applied.
 *
 * It was not: `movesTo` snapped each node after the layout had fixed its corridors,
 * and a 223 pitch became 192 at step 48 or 96 whenever the phase rounded inward.
 * The layout lands on the ladder now, so the moves ARE its positions, and a second
 * arrange of an arranged board has nothing to say.
 */
describe("what an arrange applies", () => {
  const all = ["a", "b", "c", "d"];

  it("moves each node exactly where the layout put it, at every step", () => {
    SNAP_STEPS.forEach((step) => {
      const { moved } = arrangeByFlow(design({}), positions, all, step);
      const moves = arrangeCommands(design({}), positions, all, step).filter(
        (command) => command.op === "move",
      );

      expect(moves.length).toBeGreaterThan(0);
      moves.forEach((command) => {
        if (command.op !== "move") throw new Error("filtered to moves");
        expect({ x: command.to.x, y: command.to.y }).toEqual(moved.get(command.nodeId));
      });
    });
  });

  it("has nothing to dispatch for a board it has already arranged", () => {
    const first = arrangeCommands(design({}), positions, all, GRID_STEP);
    expect(first.some((command) => command.op === "setEdgeRoute")).toBe(true);

    const arranged = applyCommands(design({}), first).design;
    const again = arrangeCommands(arranged, resolvePositions(arranged), all, GRID_STEP);

    expect(again).toEqual([]);
  });
});
