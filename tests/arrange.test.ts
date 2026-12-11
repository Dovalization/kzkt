import { describe, expect, it } from "vitest";

import { alignNodes, buildFlowArrangement, distributeNodes } from "@/board/arrange";
import { findCrowdings } from "@/board/clearance";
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

describe("buildFlowArrangement", () => {
  it("puts a chain in call order, left to right", () => {
    const { moved } = buildFlowArrangement(design, positions, ids, GRID_STEP);
    const [a, b, c] = ids.map((id) => moved.get(id)?.x ?? 0);
    expect(a).toBeLessThan(b ?? 0);
    expect(b ?? 0).toBeLessThan(c ?? 0);
  });

  /*
   * Arranging part of a board should tidy it where it sits. Teleporting the
   * cluster to the origin is what makes an arrange unusable on a subset.
   */
  it("keeps the selection where it already was", () => {
    const { moved } = buildFlowArrangement(design, positions, ids, GRID_STEP);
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
      const { moved } = buildFlowArrangement(design, positions, ids, step);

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
      const { routes } = buildFlowArrangement(spanning, positions, ids, step);
      const corridor = routes.get("ac")?.via ?? [];

      // A row on the ladder, translated by a delta on the ladder, is still on it.
      expect(corridor.length).toBeGreaterThan(0);
      corridor.forEach((point) => {
        expect(snapTo(point.y, step)).toBe(point.y);
      });
    });
  });
});

/**
 * Where the laid-out block lands when a card outside the selection sits there.
 *
 * F5 in the Phase 52 record: the block used to land on its old centre whatever was in the
 * way. It moves to the nearest clear place now, and refuses when none is within reach.
 */
describe("buildFlowArrangement beside cards it does not arrange", () => {
  const pair: Design = {
    schema: "sdc/design@1",
    title: "Pair",
    nodes: [
      { id: "a", component: "compute.app_server", replicas: 1 },
      { id: "b", component: "compute.app_server", replicas: 1 },
    ],
    edges: [{ id: "a-b", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 }],
  };
  const withOutsiders = (at: [string, Point][]): Design => ({
    ...pair,
    nodes: [...pair.nodes, ...at.map(([id]) => ({ id, component: "storage.sql", replicas: 1 }))],
  });

  it("moves the whole block to the nearest place where nothing is crowded", () => {
    const pairAt = new Map<string, Point>([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 0, y: 240 }],
    ]);
    const free = buildFlowArrangement(pair, pairAt, ["a", "b"], GRID_STEP).moved;
    const landing = free.get("b");
    const aFree = free.get("a");
    if (!landing || !aFree) throw new Error("the pair did not lay out");

    const blockedAt = new Map<string, Point>([...pairAt, ["o", landing]]);
    const { moved, refused } = buildFlowArrangement(
      withOutsiders([["o", landing]]),
      blockedAt,
      ["a", "b"],
      GRID_STEP,
    );
    const aMoved = moved.get("a");
    const bMoved = moved.get("b");
    if (!aMoved || !bMoved) throw new Error("the pair did not move");

    expect(refused).toBe(false);
    expect(findCrowdings(blockedAt, moved)).toEqual([]);
    // As a block: both cards moved by one offset from where they would have landed.
    expect({ x: aMoved.x - aFree.x, y: aMoved.y - aFree.y }).toEqual({
      x: bMoved.x - landing.x,
      y: bMoved.y - landing.y,
    });
  });

  it("refuses when every place within reach is crowded", () => {
    // The pair starts far apart, so its old centre lies in a field of cards with no gap
    // a card fits in, and no crowding it had before can excuse a new one.
    const ladder = Array.from({ length: 15 }, (_, index) => (index - 7) * 216);
    const field = ladder.flatMap((x) =>
      ladder.map((y): [string, Point] => [`o${String(x)}_${String(y)}`, { x, y }]),
    );
    const at = new Map<string, Point>([
      ["a", { x: -4000, y: 0 }],
      ["b", { x: 4000, y: 0 }],
      ...field,
    ]);

    const { moved, refused } = buildFlowArrangement(
      withOutsiders(field),
      at,
      ["a", "b"],
      GRID_STEP,
    );

    expect(refused).toBe(true);
    expect(moved.size).toBe(0);
  });
});
