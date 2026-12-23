import { describe, expect, it } from "vitest";

import { buildCandidatePortPoints } from "@/board/edge-slots";
import { CREST, getCardBounds, getCrestCentre } from "@/board/node-geometry";
import { DOT_RADIUS } from "@/board/port-geometry";
import { getPointOnSide } from "@/board/side-geometry";

import type { Point } from "@/board/projection";

/**
 * A top port rides the card's outline: on the crest's rim where the crest bulges above the top
 * edge, and on the edge where it does not.
 */

const position: Point = { x: 120, y: -48 };
const box = getCardBounds(position);
const crestCentre = getCrestCentre(position);
const glyphRadius = (CREST.diameter * CREST.glyphRatio) / 2;
const ZOOMS = [0.25, 0.5, 1, 2, 4];
const DOT_FLOOR_PX = 2;

const topPoints = buildCandidatePortPoints(() => ({ position, component: undefined }), "card", {
  x: position.x,
  y: box.maxY + 10,
})
  .filter(({ side }) => side === "top")
  .map(({ point }) => point);

const distanceBetween = (from: Point, to: Point): number =>
  Math.hypot(from.x - to.x, from.y - to.y);

describe("the top ports of a card", () => {
  it("are five, at the lattice pitch of the side", () => {
    const xs = topPoints.map((point) => point.x - position.x);

    expect(xs).toEqual([-48, -24, 0, 24, 48]);
  });

  it("lie on the crest's rim where the crest bulges, and on the top edge beyond it", () => {
    topPoints.forEach((point) => {
      const isOnRim = Math.abs(distanceBetween(point, crestCentre) - CREST.radius) < 1e-9;
      const isOnEdge = point.y === box.maxY;

      expect(isOnRim || isOnEdge).toBe(true);
    });
  });

  it("rise 16 at the middle, about 3 at 24 either side, and none at 48", () => {
    const rises = topPoints.map((point) => point.y - box.maxY);

    expect(rises[0]).toBe(0);
    expect(rises[1]).toBeCloseTo(3.28, 2);
    expect(rises[2]).toBeCloseTo(16, 9);
    expect(rises[3]).toBeCloseTo(3.28, 2);
    expect(rises[4]).toBe(0);
  });

  it.each(ZOOMS)("keep a resting dot clear of the crest glyph at zoom %s", (zoom) => {
    const dotRadius = Math.max(DOT_RADIUS, DOT_FLOOR_PX / zoom);

    topPoints.forEach((point) => {
      const clearance = distanceBetween(point, crestCentre) - dotRadius - glyphRadius;

      expect(clearance).toBeGreaterThanOrEqual(0);
    });
  });

  it("put the middle of the side at the top of the crest", () => {
    const middle = getPointOnSide(position, "top", 0.5);

    expect(middle.x).toBe(position.x);
    expect(middle.y).toBeCloseTo(crestCentre.y + CREST.radius, 9);
  });

  it("leave the other three sides on the card's edge", () => {
    expect(getPointOnSide(position, "bottom", 0.5).y).toBe(box.minY);
    expect(getPointOnSide(position, "left", 0.5).x).toBe(box.minX);
    expect(getPointOnSide(position, "right", 0.5).x).toBe(box.maxX);
  });
});
