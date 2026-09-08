import { describe, expect, it } from "vitest";

import { alignNodes, arrangeByFlow, distributeNodes } from "@/board/arrange";
import { GRID_STEP, isSnapped, SNAP_STEPS, snapTo } from "@/board/grid";
import { NODE_FOOTPRINT } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const positions = new Map<string, Point>([
  ["a", { x: 0, y: 0 }],
  ["b", { x: 100, y: 40 }],
  ["c", { x: 300, y: 90 }],
]);
const ids = ["a", "b", "c"];

describe("alignNodes", () => {
  it("takes the leftmost x when aligning left", () => {
    expect([...alignNodes(positions, ids, "left").values()].map((at) => at.x)).toEqual([0, 0, 0]);
  });

  /*
   * A position is a top-left, so aligning right edges means aligning
   * `x + width`. Doing it on the raw x is the bug that makes align-right look
   * exactly like align-left while every card is the same width.
   */
  it("aligns right EDGES, not right positions", () => {
    const moved = alignNodes(positions, ids, "right");
    const rightEdges = [...moved.values()].map((at) => at.x + NODE_FOOTPRINT.width);
    expect(new Set(rightEdges).size).toBe(1);
    expect(rightEdges[0]).toBe(300 + NODE_FOOTPRINT.width);
  });

  it("leaves the other axis alone", () => {
    const moved = alignNodes(positions, ids, "left");
    expect([...moved.values()].map((at) => at.y)).toEqual([0, 40, 90]);
  });

  it("centres on the selection, not on whichever node came first", () => {
    const moved = alignNodes(positions, ids, "centreX");
    const centre = 0 + (300 + NODE_FOOTPRINT.width - 0) / 2;
    [...moved.values()].forEach((at) => {
      expect(at.x + NODE_FOOTPRINT.width / 2).toBeCloseTo(centre);
    });
  });

  it("does nothing to a selection of one", () => {
    expect(alignNodes(positions, ["a"], "left").size).toBe(0);
  });
});

describe("distributeNodes", () => {
  it("leaves equal GAPS between neighbours", () => {
    const moved = distributeNodes(positions, ids, "horizontal");
    const xs = ids.map((id) => moved.get(id)?.x ?? 0).sort((left, right) => left - right);
    const gaps = xs.slice(1).map((x, index) => x - (xs[index] ?? 0) - NODE_FOOTPRINT.width);
    expect(gaps[0]).toBeCloseTo(gaps[1] ?? 0);
  });

  it("holds the two outermost nodes still", () => {
    const moved = distributeNodes(positions, ids, "horizontal");
    expect(moved.get("a")?.x).toBeCloseTo(0);
    expect(moved.get("c")?.x).toBeCloseTo(300);
  });

  // Two nodes already have exactly one gap; there is nothing between them.
  it("needs three nodes to mean anything", () => {
    expect(distributeNodes(positions, ["a", "b"], "horizontal").size).toBe(0);
  });
});

const design: Design = {
  schema: "sdc/design@1",
  title: "arrange fixture",
  nodes: [
    { id: "a", component: "client.browser", replicas: 1 },
    { id: "b", component: "compute.app_server", replicas: 1 },
    { id: "c", component: "storage.sql", replicas: 1 },
  ],
  edges: [
    { id: "ab", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 },
    { id: "bc", from: { node: "b" }, to: { node: "c" }, mode: "sync", fanout: 1 },
  ],
};

describe("arrangeByFlow", () => {
  it("puts a chain in call order, left to right", () => {
    const { moved } = arrangeByFlow(design, positions, ids, GRID_STEP);
    const [a, b, c] = ids.map((id) => moved.get(id)?.x ?? 0);
    expect(a).toBeLessThan(b ?? 0);
    expect(b ?? 0).toBeLessThan(c ?? 0);
  });

  /*
   * Arranging part of a board should tidy it where it sits. Teleporting the
   * cluster to the origin is what makes an arrange unusable on a subset.
   */
  it("keeps the selection where it already was", () => {
    const { moved } = arrangeByFlow(design, positions, ids, GRID_STEP);
    const before = [...positions.values()];
    const after = [...moved.values()];
    const centre = (points: Point[], axis: "x" | "y") =>
      (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2;

    // To within half a step: the translation is snapped once, so the cluster
    // lands on the ladder rather than exactly on its old centre.
    expect(Math.abs(centre(after, "x") - centre(before, "x"))).toBeLessThanOrEqual(GRID_STEP / 2);
    expect(Math.abs(centre(after, "y") - centre(before, "y"))).toBeLessThanOrEqual(GRID_STEP / 2);
  });

  it("lands every node on the ladder, so the snap that follows moves nothing", () => {
    // The whole of Phase 48.5 from the caller's side. `movesTo` snaps whatever it is
    // handed; if this were off the ladder, each node would round on its own and two
    // rows a pitch apart would land on different lines whenever their phase differed.
    SNAP_STEPS.forEach((step) => {
      const { moved } = arrangeByFlow(design, positions, ids, step);

      expect(moved.size).toBe(ids.length);
      moved.forEach((at) => {
        expect(isSnapped(at, step)).toBe(true);
      });
    });
  });

  it("carries a corridor by the same translation as the cards", () => {
    const spanning: Design = {
      ...design,
      edges: [
        ...design.edges,
        { id: "ac", from: { node: "a" }, to: { node: "c" }, mode: "sync", fanout: 1 },
      ],
    };

    SNAP_STEPS.forEach((step) => {
      const { routes } = arrangeByFlow(spanning, positions, ids, step);
      const corridor = routes.get("ac")?.via ?? [];

      // A row on the ladder, translated by a delta on the ladder, is still on it.
      expect(corridor.length).toBeGreaterThan(0);
      corridor.forEach((point) => {
        expect(snapTo(point.y, step)).toBe(point.y);
      });
    });
  });
});
