import { describe, expect, it } from "vitest";

import { GRID_STEP } from "@/board/grid";
import { arrangeCommands } from "@/board/interaction/arrange-commands";

import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * What an arrange does to the routes it did not write.
 *
 * The rule under test is an asymmetry: an edge with both ends in the selection
 * loses its whole route, and an edge with one end in it loses only that end's
 * pin and the bend. The other end's pin is a decision about a card the arrange
 * never touched, and clearing it would be the arrange undoing an aim for no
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
  it("loses its whole route, pins and bend together", () => {
    const aimed = design({ ab: { from: { side: "top" }, to: { side: "left" }, via: bend } });

    expect(routeCommands(aimed, ["a", "b"])).toEqual([{ op: "unsetEdgeRoute", edgeId: "ab" }]);
  });

  it("gets no command when it had no route to lose", () => {
    expect(routeCommands(design({}), ["a", "b"])).toEqual([]);
  });
});

describe("an edge crossing the selection's boundary", () => {
  it("loses the pin on the end INSIDE, and keeps the one outside", () => {
    // `b` is arranged and `c` is not: the start moved and the end did not.
    const aimed = design({ bc: { from: { side: "top" }, to: { side: "left" } } });

    expect(routeCommands(aimed, ["a", "b"])).toEqual([
      { op: "setEdgeRoute", edgeId: "bc", route: { to: { side: "left" } } },
    ]);
  });

  it("finds the inside end whichever end it is", () => {
    // The mirror: `b` is arranged and `a` is not, so the END is what moved.
    const aimed = design({ ab: { from: { side: "top" }, to: { side: "left" } } });

    expect(routeCommands(aimed, ["b", "c"])).toEqual([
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
    const aimed = design({ bc: { from: { side: "top" } } });

    expect(routeCommands(aimed, ["a", "b"])).toEqual([{ op: "unsetEdgeRoute", edgeId: "bc" }]);
  });

  it("gets no command when only the outside end was aimed", () => {
    // The pin it would keep is the only thing there, so there is nothing to
    // write — and a `setEdgeRoute` restating it is a history entry for no change.
    const aimed = design({ bc: { to: { side: "left" } } });

    expect(routeCommands(aimed, ["a", "b"])).toEqual([]);
  });
});

describe("an edge with neither end in the selection", () => {
  it("is not touched, however it was aimed", () => {
    const aimed = design({ cd: { from: { side: "top" }, to: { side: "left" }, via: bend } });

    expect(routeCommands(aimed, ["a", "b"])).toEqual([]);
  });
});

describe("a selection the arrange cannot lay out", () => {
  it("clears nothing, because it moved nothing", () => {
    const aimed = design({
      ab: { from: { side: "top" } },
      bc: { from: { side: "top" }, via: bend },
    });

    expect(arrangeCommands(aimed, positions, ["b"], GRID_STEP)).toEqual([]);
  });
});
