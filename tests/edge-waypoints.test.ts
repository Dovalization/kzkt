import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEdgeAttachments, findKeptDeclaredBends } from "@/board/edge-anchors";
import { buildEdgePath, buildOffsetPoint, ORTHOGONAL_STUB } from "@/board/edge-geometry";

import type { Point } from "@/board/projection";
import type { Design, EdgeRoute, EdgeSide } from "kzkt/design/design";

/**
 * Which declared waypoints an edge walks through.
 *
 * The trim has one job: a waypoint BETWEEN a stub's end and its card is dropped,
 * because walking out to it and back draws a reversal. It had that backwards on
 * the two vertical sides — world +y is up, so a `bottom` stub ends at a smaller
 * y than its card — and every route fixed off a top or bottom port lost its
 * whole bend. `edge-bends.test.ts` never noticed because its two cards sit side
 * by side, so every route it draws runs between a right side and a left one.
 */

const SIDES: EdgeSide[] = ["top", "right", "bottom", "left"];
const STUB = 24;

/** A stub's far end, and the points one lane ahead of it and halfway back along it. */
const around = (anchor: Point, side: EdgeSide) => {
  const end = buildOffsetPoint(anchor, side, STUB);
  return {
    end,
    ahead: buildOffsetPoint(end, side, STUB),
    behind: buildOffsetPoint(end, side, -STUB / 2),
  };
};

describe("findKeptDeclaredBends, on every side", () => {
  // Far enough away, and facing the other way, that no waypoint here is behind it.
  const farRight = { at: { x: 10_000, y: 0 }, side: "left" as const };
  const farLeft = { at: { x: -10_000, y: 0 }, side: "right" as const };

  SIDES.forEach((side) => {
    it(`keeps a waypoint ahead of a ${side} stub it leaves by, and drops one behind it`, () => {
      const { end, ahead, behind } = around({ x: 0, y: 0 }, side);

      expect(findKeptDeclaredBends([ahead], end, side, farRight.at, farRight.side)).toEqual([0]);
      expect(findKeptDeclaredBends([behind], end, side, farRight.at, farRight.side)).toEqual([]);
    });

    it(`keeps a waypoint ahead of a ${side} stub it arrives by, and drops one behind it`, () => {
      const { end, ahead, behind } = around({ x: 0, y: 0 }, side);

      expect(findKeptDeclaredBends([ahead], farLeft.at, farLeft.side, end, side)).toEqual([0]);
      expect(findKeptDeclaredBends([behind], farLeft.at, farLeft.side, end, side)).toEqual([]);
    });
  });

  it("answers by index into the DECLARED array, survivors and all", () => {
    const { end, ahead, behind } = around({ x: 0, y: 0 }, "bottom");

    expect(
      findKeptDeclaredBends([behind, ahead, behind], end, "bottom", farRight.at, farRight.side),
    ).toEqual([1]);
  });
});

/**
 * The shape the corpus's one authored route takes: out of a bottom port, along
 * the channel between two rows, into a top port. Drawn against the real router,
 * so this is the case a user actually hits rather than the predicate alone.
 */
describe("a route fixed off a vertical port", () => {
  const REGISTRY = loadComponentRegistry();

  const design = (route: EdgeRoute): Design => ({
    schema: "sdc/design@1",
    title: "Bent",
    nodes: [
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "db", component: "storage.sql", replicas: 1 },
    ],
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    layout: { api: { x: 0, y: 0 }, db: { x: 576, y: -240 } },
    routes: { "api-db": route },
  });

  const drawn = (route: EdgeRoute): Point[] => {
    const attachment = buildEdgeAttachments(design(route), REGISTRY).get("api-db");
    if (!attachment) throw new Error("the fixture lost its edge");
    return buildEdgePath(attachment.from, attachment.to, attachment);
  };

  it("walks through the bend it was given", () => {
    const corridor = [
      { x: 0, y: -120 },
      { x: 576, y: -120 },
    ];
    const path = drawn({ from: { side: "bottom" }, to: { side: "top" }, via: corridor });

    corridor.forEach((point) => {
      expect(path).toContainEqual(point);
    });
  });

  it("still trims a waypoint tucked between the stub's end and the card", () => {
    // The card's bottom edge is at −84 and the stub ends past it; a waypoint at −90 is
    // behind the stub, and walking to it would draw the reversal the trim exists for.
    // Both numbers moved with the card at 168 — the old −84 IS the bottom edge now.
    const tucked = { x: 0, y: -90 };
    const path = drawn({ from: { side: "bottom" }, to: { side: "top" }, via: [tucked] });

    expect(path).not.toContainEqual(tucked);
  });
});

/**
 * E10: a bend somebody placed is not affected by anything else on the board.
 *
 * The audit's case. A stub grows when a neighbour sorts ahead of it on the same
 * side, and the trim then dropped every waypoint the longer stub had overtaken —
 * so a bend 36 units out survived alone and vanished the moment a second edge
 * joined the side, with nothing in the document changed. A bent edge keeps the
 * plain stub now, whatever its slot.
 */
describe("a bend, as neighbours join the side", () => {
  const REGISTRY = loadComponentRegistry();
  const corner = [
    { x: 132, y: 0 },
    { x: 132, y: 240 },
  ];

  const design = (neighbours: number): Design => ({
    schema: "sdc/design@1",
    title: "Crowded",
    nodes: [
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "db", component: "storage.sql", replicas: 1 },
      ...Array.from({ length: neighbours }, (_, index) => ({
        id: `db${String(index + 2)}`,
        component: "storage.sql",
        replicas: 1,
      })),
    ],
    edges: [
      { id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 },
      ...Array.from({ length: neighbours }, (_, index) => ({
        id: `api-db${String(index + 2)}`,
        from: { node: "api" },
        to: { node: `db${String(index + 2)}` },
        mode: "sync" as const,
        fanout: 1,
      })),
    ],
    layout: {
      api: { x: 0, y: 0 },
      db: { x: 720, y: 240 },
      // Below the bent edge's target, so each one sorts AHEAD of it on the side.
      ...Object.fromEntries(
        Array.from({ length: neighbours }, (_, index) => [
          `db${String(index + 2)}`,
          { x: 720, y: -240 * (index + 1) },
        ]),
      ),
    },
    routes: { "api-db": { via: corner } },
  });

  const drawn = (neighbours: number): Point[] => {
    const attachment = buildEdgeAttachments(design(neighbours), REGISTRY).get("api-db");
    if (!attachment) throw new Error("the fixture lost its edge");
    return buildEdgePath(attachment.from, attachment.to, attachment);
  };

  it("is walked when the edge is alone on its side", () => {
    corner.forEach((point) => {
      expect(drawn(0)).toContainEqual(point);
    });
  });

  it("is still walked after one, and after two, more edges join the side", () => {
    [1, 2].forEach((neighbours) => {
      corner.forEach((point) => {
        expect(drawn(neighbours), `${String(neighbours)} neighbour(s)`).toContainEqual(point);
      });
    });
  });

  it("keeps the plain stub, so the line reaches the bend without doubling back", () => {
    const attachment = buildEdgeAttachments(design(2), REGISTRY).get("api-db");

    expect(attachment?.fromStub).toBe(ORTHOGONAL_STUB);
  });
});

/**
 * The walk back onto the arriving stub does not reverse the segment that reached the
 * last waypoint.
 *
 * A bend outlives a side change now (ADR-039), so a waypoint can sit past the new
 * stub's line on the axis the line arrives on. The staircase closed on that same axis,
 * so the line went out to the waypoint and came straight back — a 30-unit spur where
 * the user had put a bend. It closes on the other axis first when the free axis would
 * reverse. P8 in `scope-edge-model.md`.
 */
describe("a bend past the stub it now arrives at", () => {
  const REGISTRY = loadComponentRegistry();
  const document: Design = {
    schema: "sdc/design@1",
    title: "Spur",
    nodes: [
      { id: "a", component: "compute.app_server", replicas: 1 },
      { id: "b", component: "compute.app_server", replicas: 1 },
    ],
    edges: [{ id: "e", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 }],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
    // The bend was placed for a left-side arrival; the end was then fixed to the top.
    routes: {
      e: { from: { side: "right" }, to: { side: "top", slot: 2 }, via: [{ x: 200, y: 150 }] },
    },
  };

  it("draws no segment that doubles back on the one before it", () => {
    const attachment = buildEdgeAttachments(document, REGISTRY).get("e");
    if (!attachment) throw new Error("the fixture lost its edge");

    const path = buildEdgePath(attachment.from, attachment.to, attachment);
    const headings = path.slice(1).map((point, index) => {
      const previous = path[index];
      if (!previous) throw new Error("unreachable");
      return { dx: Math.sign(point.x - previous.x), dy: Math.sign(point.y - previous.y) };
    });

    headings.slice(1).forEach((heading, index) => {
      const before = headings[index];
      if (!before) throw new Error("unreachable");
      const reverses =
        (heading.dx !== 0 && heading.dx === -before.dx) ||
        (heading.dy !== 0 && heading.dy === -before.dy);
      expect(reverses).toBe(false);
    });
  });

  it("still walks through the bend", () => {
    const attachment = buildEdgeAttachments(document, REGISTRY).get("e");

    expect(attachment?.via).toContainEqual({ x: 200, y: 150 });
  });
});
