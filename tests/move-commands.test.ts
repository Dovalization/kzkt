import { describe, expect, it } from "vitest";

import { GRID_STEP, isSnapped } from "@/board/grid";
import { planMoves } from "@/board/interaction/move-command";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * The funnel every bulk position change goes through.
 *
 * `planMove` already had the argument for existing — "a snap somebody has to
 * remember is a snap somebody forgets" — and the arrange panel was the call
 * site that forgot, building its `move` by hand and writing whatever
 * `buildLayeredLayout` produced. Which is off the grid more often than not: a column
 * is centred on `(row − (n − 1) / 2) × 168`, a half-step whenever the column
 * holds an even number of nodes.
 */

const design: Design = {
  schema: "sdc/design@1",
  title: "moves",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 0, y: 0, layer: 2 }, db: { x: 240, y: 0 } },
};

const from = new Map<string, Point>([
  ["api", { x: 0, y: 0 }],
  ["db", { x: 240, y: 0 }],
]);

const moves = (to: Iterable<readonly [string, Point]>) =>
  planMoves(design, from, new Map(to), GRID_STEP);

describe("planMoves", () => {
  it("puts every target on the grid", () => {
    // The half-step an even column produces, straight from `buildLayeredLayout`.
    const commands = moves([["api", { x: 100, y: -84 }]]);

    expect(commands).toHaveLength(1);
    const [command] = commands;
    if (command?.op !== "move") throw new Error("a move should be a move");
    expect(isSnapped({ x: command.to.x, y: command.to.y }, GRID_STEP)).toBe(true);
  });

  it("names nothing for a node already where it is asked to go", () => {
    expect(moves([["db", { x: 240, y: 0 }]])).toEqual([]);
  });

  it("names nothing for a target that snaps back to where the node is", () => {
    // The comparison has to be against the SNAPPED target: three units off is
    // not a move once the ladder has had its say, and dispatching it would put
    // an entry in the history for a board that did not change.
    expect(moves([["db", { x: 243, y: 2 }]])).toEqual([]);
  });

  it("keeps a layer the move was not about", () => {
    // `move` REPLACES the hint, so paint order is dropped unless carried —
    // invariant 5's one legitimate renderer field.
    const [command] = moves([["api", { x: 96, y: 48 }]]);
    if (command?.op !== "move") throw new Error("a move should be a move");

    expect(command.to).toMatchObject({ x: 96, y: 48, layer: 2 });
  });

  it("moves every node that has somewhere to be", () => {
    const commands = moves([
      ["api", { x: 96, y: 0 }],
      ["db", { x: 336, y: 0 }],
    ]);

    expect(commands.map((command) => (command.op === "move" ? command.nodeId : ""))).toEqual([
      "api",
      "db",
    ]);
  });
});
