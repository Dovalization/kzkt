import { describe, expect, it } from "vitest";

import {
  alignNodes,
  buildFlowArrangement,
  distributeNodes,
  findNearestClearSpot,
} from "@/board/arrange";
import { findCrowdings } from "@/board/clearance";
import { GRID_STEP, isSnapped, SNAP_STEPS, snapTo } from "@/board/grid";
import { CARD_SIZE } from "@/board/node-geometry";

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
    const rightEdges = [...moved.values()].map((at) => at.x + CARD_SIZE.width);
    expect(new Set(rightEdges).size).toBe(1);
    expect(rightEdges[0]).toBe(300 + CARD_SIZE.width);
  });

  it("leaves the other axis alone", () => {
    const moved = alignNodes(positions, ids, "left");
    expect([...moved.values()].map((at) => at.y)).toEqual([0, 40, 90]);
  });

  it("centres on the selection, not on whichever node came first", () => {
    const moved = alignNodes(positions, ids, "centreX");
    const centre = 0 + (300 + CARD_SIZE.width - 0) / 2;
    [...moved.values()].forEach((at) => {
      expect(at.x + CARD_SIZE.width / 2).toBeCloseTo(centre);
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
    const gaps = xs.slice(1).map((x, index) => x - (xs[index] ?? 0) - CARD_SIZE.width);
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
  title: "arrange fixture",
  nodes: [
    { id: "a", componentId: "client.browser", replicas: 1 },
    { id: "b", componentId: "app-server", replicas: 1 },
    { id: "c", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    { id: "ab", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
    { id: "bc", from: { nodeId: "b" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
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
    // The whole of Phase 48.5 from the caller's side. `planMoves` snaps whatever it is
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

  it("carries a route by the same translation as the cards", () => {
    const spanning: Design = {
      ...design,
      edges: [
        ...design.edges,
        { id: "ac", from: { nodeId: "a" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
      ],
    };

    SNAP_STEPS.forEach((step) => {
      const { routes } = buildFlowArrangement(spanning, positions, ids, step);
      const route = routes.get("ac")?.waypoints ?? [];

      // A row on the ladder, translated by a delta on the ladder, is still on it.
      expect(route.length).toBeGreaterThan(0);
      route.forEach((point) => {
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
    title: "Pair",
    nodes: [
      { id: "a", componentId: "app-server", replicas: 1 },
      { id: "b", componentId: "app-server", replicas: 1 },
    ],
    edges: [{ id: "a-b", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 }],
  };
  const withOutsiders = (at: [string, Point][]): Design => ({
    ...pair,
    nodes: [...pair.nodes, ...at.map(([id]) => ({ id, componentId: "sql-store", replicas: 1 }))],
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

describe("findNearestClearSpot", () => {
  const cards = new Map<string, Point>([["client", { x: 0, y: 0 }]]);

  it("keeps a place that is already clear", () => {
    const wanted = { x: 2000, y: 2000 };

    expect(findNearestClearSpot(cards, wanted, GRID_STEP)).toEqual(wanted);
  });

  it("moves a crowded place to a clear one, which is not far", () => {
    const wanted = { x: 0, y: 0 };
    const spot = findNearestClearSpot(cards, wanted, GRID_STEP);

    expect(spot).toBeDefined();
    if (!spot) return;
    expect(findCrowdings(cards, new Map([["new", spot]]))).toEqual([]);
    expect(Math.hypot(spot.x, spot.y)).toBeLessThan(30 * GRID_STEP);
  });

  it("finds nothing when the whole reach is crowded", () => {
    // Past the reach of the search on every side.
    const offsets = Array.from({ length: 21 }, (_, index) => (index - 10) * 100);
    const wall = new Map<string, Point>(
      offsets.flatMap((x) =>
        offsets.map((y): [string, Point] => [`${x.toString()}:${y.toString()}`, { x, y }]),
      ),
    );

    expect(findNearestClearSpot(wall, { x: 0, y: 0 }, GRID_STEP)).toBeUndefined();
  });
});
