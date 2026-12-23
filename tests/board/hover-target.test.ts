import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { toDrawnAttachment } from "@/board/drawn-attachment";
import { buildEdgeAttachments, resolveEdgeAttachments } from "@/board/edge-attachments";
import { getEdgeApexPoint } from "@/board/edge-geometry";
import { buildCandidatePorts } from "@/board/edge-slots";
import { buildHoverTarget } from "@/board/interaction/hover-target";
import { resolvePositions } from "@/board/layout";
import { getFooterDrop, getStatusBadgeGroupBounds } from "@/board/node-frame";
import { getBodyRowBounds } from "@/board/node-geometry";
import { pickAt } from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { BoardShowing } from "@/board/picking";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * A hit, turned into hover state.
 *
 * `hover-target.ts` was pulled out of `viewport-controls` because it "answers
 * one question with no side effects at all" — and then had no test, so the
 * question was only ever asked through a pointer.
 *
 * What matters here is not which thing is under the point (that is
 * `picking.test.ts`) but what a hit RESOLVES to: which hits collapse onto their
 * node, which keep an identity of their own, and where the tooltip anchor lands
 * for each.
 */

const SCREEN = { width: 1200, height: 800 };
const REGISTRY = buildComponentRegistry();
const PROJECTOR = buildProjector(DEFAULT_CAMERA, SCREEN);

const node = (id: string) => ({ id, componentId: "app-server", replicas: 1 });

const board = (): Design => ({
  title: "Hovering",
  nodes: [node("left"), node("right")],
  edges: [
    {
      id: "left-right",
      from: { nodeId: "left" },
      to: { nodeId: "right" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
    },
  ],
  layout: { left: { x: -320, y: 0 }, right: { x: 320, y: 0 } },
});

const hoverAt = (design: Design, point: Point, showing: BoardShowing = {}) =>
  buildHoverTarget(
    pickAt(design, REGISTRY, PROJECTOR, point, showing),
    design,
    REGISTRY,
    PROJECTOR,
    point,
    showing,
  );

/** The screen point over a node's own centre. */
const overNode = (design: Design, id: string): Point => {
  const position = resolvePositions(design).get(id);
  if (!position) throw new Error(`fixture: no position for ${id}`);
  return PROJECTOR.project(position);
};

describe("what a hover resolves to", () => {
  it("is nothing over empty board", () => {
    expect(hoverAt(board(), { x: 5, y: 5 })).toBeUndefined();
  });

  it("is the node, over the node", () => {
    const design = board();

    expect(hoverAt(design, overNode(design, "left"))).toEqual({ kind: "node", nodeId: "left" });
  });

  /**
   * A port is part of the node's face rather than a thing of its own, so it
   * collapses. The card's own controls stay revealed while the pointer is on a
   * port, which is the behaviour this collapse buys.
   */
  it("collapses a port onto its node", () => {
    const design = board();
    const position = resolvePositions(design).get("left");
    if (!position) throw new Error("fixture: no position");
    const component = REGISTRY.get("app-server");
    if (!component) throw new Error("fixture: no component");

    // The dots the card actually draws, which is `buildCandidatePorts` now —
    // `portAnchors` answered this from a left/right placement nothing strokes.
    const anchor = buildCandidatePorts(() => ({ position, component }), "left")[0];
    if (!anchor) throw new Error("fixture: no port");

    expect(hoverAt(design, PROJECTOR.project(anchor.point))).toEqual({
      kind: "node",
      nodeId: "left",
    });
  });
});

describe("where a tooltip anchors", () => {
  /**
   * The group's own box, not the pointer. Entering a disc from either side has
   * to land the tooltip in one place or it reads as jitter.
   */
  it("puts a badge hover on the run's box rather than under the pointer", () => {
    const design = board();
    const showing: BoardShowing = {
      badgeGroupCounts: new Map([["left", [2]]]),
      addressed: new Set(),
    };
    const position = resolvePositions(design).get("left");
    if (!position) throw new Error("fixture: no position");

    const bounds = getStatusBadgeGroupBounds(position, [2], 0);
    const hovered = hoverAt(
      design,
      PROJECTOR.project({ x: bounds.minX + 1, y: bounds.minY + 1 }),
      showing,
    );

    expect(hovered?.kind).toBe("badgeGroup");
    if (hovered?.kind !== "badgeGroup") return;

    const expected = PROJECTOR.project({ x: bounds.minX, y: bounds.maxY });
    expect(hovered.screen.minX).toBeCloseTo(expected.x, 6);
    expect(hovered.screen.maxX).toBeGreaterThan(hovered.screen.minX);
  });

  /**
   * A curve has no box, so an edge anchors on its apex — the one point that
   * stays put while the pointer travels along the line.
   */
  it("puts an edge hover on the apex, as a zero-size rect", () => {
    const design = board();
    const positions = resolvePositions(design);
    const edge = design.edges[0];
    if (!edge) throw new Error("fixture: no edge");

    // The SAME resolution the board draws through. This read the deleted
    // `edgeAnchors`, which put every `out` on a card's right — so the apex it
    // computed was on a line nothing strokes.
    const span = resolveEdgeAttachments(design, (nodeId) => {
      const position = positions.get(nodeId);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }).get(edge.id);
    if (!span) throw new Error("fixture: edge has no span");

    const apex = PROJECTOR.project(getEdgeApexPoint(span.from, span.to, span));
    // Deliberately NOT at the apex: hovering there would let "anchored on the
    // apex" and "anchored on the pointer" agree, and the point of the anchor is
    // that they do not.
    const alongTheCurve = PROJECTOR.project({ x: -90, y: -23 });
    const hovered = hoverAt(design, alongTheCurve);

    expect(hovered?.kind).toBe("edge");
    if (hovered?.kind !== "edge") return;

    expect(hovered.screen.minX).toBeCloseTo(hovered.screen.maxX, 10);
    expect(hovered.screen.minY).toBeCloseTo(hovered.screen.maxY, 10);
    expect(hovered.screen.minX).toBeCloseTo(apex.x, 6);
    expect(hovered.screen.minX).not.toBeCloseTo(alongTheCurve.x, 3);
  });

  it("puts an edge hover on the apex of the line as drawn, over an open footer", () => {
    // `top` over `under`, so the edge leaves `top` by its bottom side.
    const design: Design = {
      ...board(),
      nodes: [node("top"), node("under")],
      edges: [
        {
          id: "top-under",
          from: { nodeId: "top" },
          to: { nodeId: "under" },
          mode: "sync",
          fanout: { byRequestClass: { default: 1 } },
        },
      ],
      layout: { top: { x: 0, y: 0 }, under: { x: 0, y: -312 } },
    };
    const placed = buildEdgeAttachments(design, REGISTRY).get("top-under");
    if (!placed) throw new Error("fixture: edge has no span");
    const drawn = toDrawnAttachment(placed, getFooterDrop(1), 0);
    const drawnApex = PROJECTOR.project(getEdgeApexPoint(drawn.from, drawn.to, drawn));
    const placedApex = PROJECTOR.project(getEdgeApexPoint(placed.from, placed.to, placed));
    const onTheLine = PROJECTOR.project({ x: 0, y: -190 });

    const hovered = hoverAt(design, onTheLine, { openFooterNodeIds: new Set(["top"]) });

    expect(hovered?.kind).toBe("edge");
    if (hovered?.kind !== "edge") return;
    expect(drawnApex.y).not.toBeCloseTo(placedApex.y, 1);
    expect(hovered.screen.minY).toBeCloseTo(drawnApex.y, 6);
  });

  /**
   * `Hovered` has no group arm: a group's bare region has nothing of its own to
   * say, so it reads like empty board rather than raising anything.
   */
  it("says nothing for a group's own region", () => {
    const design: Design = {
      ...board(),
      groups: [{ id: "box", label: "Box", tags: [], childIds: ["left", "right"] }],
    };

    // Inside the group's own bounds and clear of either card — `pickAt` does
    // return a `group` hit here, which is what makes the filter load-bearing
    // rather than vacuous.
    const insideTheBox = PROJECTOR.project({ x: 0, y: 98 });
    expect(pickAt(design, REGISTRY, PROJECTOR, insideTheBox, {})).toEqual({
      kind: "group",
      groupId: "box",
    });
    expect(hoverAt(design, insideTheBox)).toBeUndefined();
  });
});

describe("a waits-on row", () => {
  const overWaitsOnRow = (design: Design): Point => {
    const position = resolvePositions(design).get("left");
    if (!position) throw new Error("fixture: no position");
    const row = getBodyRowBounds(position, 3);
    if (!row) throw new Error("fixture: no row");
    return PROJECTOR.project({ x: (row.minX + row.maxX) / 2, y: (row.minY + row.maxY) / 2 });
  };

  it("is its own hover, anchored on the row, so the panel can give the whole name", () => {
    const design = board();
    const hovered = hoverAt(design, overWaitsOnRow(design), {
      waitsOnRows: new Map([["left", 3]]),
    });

    expect(hovered?.kind).toBe("waitsOn");
    if (hovered?.kind !== "waitsOn") return;
    expect(hovered.nodeId).toBe("left");
    expect(hovered.screen.maxX - hovered.screen.minX).toBeGreaterThan(100);
  });

  it("is the node, on the rest of the card", () => {
    const design = board();
    const position = resolvePositions(design).get("left");
    const otherRow = position && getBodyRowBounds(position, 1);
    if (!otherRow) throw new Error("fixture: no row");
    const point = PROJECTOR.project({
      x: otherRow.minX + 4,
      y: (otherRow.minY + otherRow.maxY) / 2,
    });

    expect(hoverAt(design, point, { waitsOnRows: new Map([["left", 3]]) })).toEqual({
      kind: "node",
      nodeId: "left",
    });
  });

  it("is the node, where the node waits on nothing", () => {
    const design = board();

    expect(hoverAt(design, overWaitsOnRow(design))).toEqual({ kind: "node", nodeId: "left" });
  });
});
