import { applyCommands } from "kzkt/design/commands";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildFlowArrangement } from "@/board/arrange";
import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
import { arrangeCommands } from "@/board/interaction/arrange-commands";
import { resolvePositions } from "@/board/layout";

import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * What an arrange writes for the routes it touches.
 *
 * Every end on a card the arrange laid out gets the board's side for the new layout,
 * written down, and a pin or a bend on that edge goes. An end on a card outside the
 * selection keeps what it had, because the arrange never touched that card. The arrange
 * used to remove the entry, and an edge with no entry floats. F8 in the Phase 52 record.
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
  arrangeCommands(of, positions, nodeIds, GRID_STEP, COMPONENT_REGISTRY).commands.filter(
    (command) => command.op === "setEdgeRoute" || command.op === "unsetEdgeRoute",
  );

/** The route an arrange leaves on one edge, once its commands are applied. */
const routeAfter = (of: Design, nodeIds: readonly string[], edgeId: string) =>
  applyCommands(of, arrangeCommands(of, positions, nodeIds, GRID_STEP, COMPONENT_REGISTRY).commands)
    .design.routes?.[edgeId];

const bend = [{ x: 24, y: 48 }];
const boardsSide = { side: expect.any(String) };

describe("an edge with both ends in the selection", () => {
  it("gets the board's sides for the new layout, and its pin and bend go", () => {
    const fixed = design({
      ab: { from: { side: "top", slot: 0 }, to: { side: "left" }, via: bend },
    });

    expect(routeAfter(fixed, ["a", "b"], "ab")).toEqual({
      from: { side: "right" },
      to: { side: "left" },
    });
  });

  it("gets the board's sides when it had no entry at all", () => {
    expect(routeAfter(design({}), ["a", "b"], "ab")).toEqual({
      from: { side: "right" },
      to: { side: "left" },
    });
  });
});

describe("an edge crossing the selection's boundary", () => {
  it("gets the board's side on the end INSIDE, and keeps the one outside, port and all", () => {
    // `b` is arranged and `c` is not: the start moved and the end did not.
    const fixed = design({ bc: { from: { side: "top", slot: 0 }, to: { side: "left", slot: 1 } } });

    expect(routeAfter(fixed, ["a", "b"], "bc")).toEqual({
      from: boardsSide,
      to: { side: "left", slot: 1 },
    });
  });

  it("finds the inside end whichever end it is", () => {
    // The mirror: `b` is arranged and `a` is not, so the END is what moved.
    const fixed = design({ ab: { from: { side: "top" }, to: { side: "left", slot: 2 } } });

    expect(routeAfter(fixed, ["b", "c"], "ab")).toEqual({ from: { side: "top" }, to: boardsSide });
  });

  it("drops the bend, because it names where the moved card was", () => {
    const bent = design({ bc: { to: { side: "left" }, via: bend } });

    expect(routeAfter(bent, ["a", "b"], "bc")).toEqual({ from: boardsSide, to: { side: "left" } });
  });

  it("writes the inside end when the entry named only the outside one", () => {
    const fixed = design({ bc: { to: { side: "left" } } });

    expect(routeAfter(fixed, ["a", "b"], "bc")).toEqual({ from: boardsSide, to: { side: "left" } });
  });
});

describe("an edge with neither end in the selection", () => {
  it("is not touched, however it was fixed", () => {
    const fixed = design({ cd: { from: { side: "top" }, to: { side: "left" }, via: bend } });
    const named = routeCommands(fixed, ["a", "b"]).filter(
      (command) => "edgeId" in command && command.edgeId === "cd",
    );

    expect(named).toEqual([]);
  });
});

describe("a selection the arrange cannot lay out", () => {
  it("clears nothing, because it moved nothing", () => {
    const fixed = design({
      ab: { from: { side: "top" } },
      bc: { from: { side: "top" }, via: bend },
    });

    expect(
      arrangeCommands(fixed, positions, ["b"], GRID_STEP, COMPONENT_REGISTRY).commands,
    ).toEqual([]);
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
      const { moved } = buildFlowArrangement(design({}), positions, all, step);
      const moves = arrangeCommands(
        design({}),
        positions,
        all,
        step,
        COMPONENT_REGISTRY,
      ).commands.filter((command) => command.op === "move");

      expect(moves.length).toBeGreaterThan(0);
      moves.forEach((command) => {
        if (command.op !== "move") throw new Error("filtered to moves");
        expect({ x: command.to.x, y: command.to.y }).toEqual(moved.get(command.nodeId));
      });
    });
  });

  it("has nothing to dispatch for a board it has already arranged", () => {
    const { commands: first } = arrangeCommands(
      design({}),
      positions,
      all,
      GRID_STEP,
      COMPONENT_REGISTRY,
    );
    expect(first.some((command) => command.op === "setEdgeRoute")).toBe(true);

    const arranged = applyCommands(design({}), first).design;
    const { commands: again } = arrangeCommands(
      arranged,
      resolvePositions(arranged),
      all,
      GRID_STEP,
      COMPONENT_REGISTRY,
    );

    expect(again).toEqual([]);
  });
});
