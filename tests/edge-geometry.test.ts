import { describe, expect, it } from "vitest";

import { distanceToEdge, edgeApexPoint, edgeControlPoint } from "@/engine/edge-geometry";

import type { Point } from "@/engine/projection";

/**
 * Where a label on an edge goes.
 *
 * The mistake this exists to prevent is a specific and tempting one:
 * `edgeControlPoint` is exported, it is named like a midpoint, and it is what a
 * chip was very nearly anchored to. A quadratic's control point does not lie on
 * its curve — it sits a full bow above the chord where the curve reaches half
 * of one — so a chip there would float clear of the edge it belongs to, and the
 * error grows with the span because the bow does.
 *
 * `distanceToEdge` samples the same curve the renderer strokes, which makes it
 * the honest oracle for "is this point on the line": it is what the POINTER
 * already agrees the edge is.
 */

const SPANS: [string, Point, Point][] = [
  ["a short hop", { x: 0, y: 0 }, { x: 120, y: 0 }],
  ["a wide span", { x: -900, y: 40 }, { x: 900, y: -40 }],
  ["a vertical run", { x: 200, y: -600 }, { x: 200, y: 600 }],
  ["a backward edge", { x: 500, y: 100 }, { x: -300, y: 260 }],
];

describe("edgeApexPoint", () => {
  it.each(SPANS)("lands on the drawn curve for %s", (_name, start, end) => {
    // Sampled at 24 points, so the oracle itself is only accurate to a fraction
    // of a world unit — well inside the width of the line being tested.
    expect(distanceToEdge(start, end, edgeApexPoint(start, end))).toBeLessThan(1);
  });

  it.each(SPANS)("is not the control point for %s", (_name, start, end) => {
    const control = edgeControlPoint(start, end);
    const apex = edgeApexPoint(start, end);

    // Same x — the bow is vertical — and half the rise, which is the whole
    // claim. If these ever coincide, the curve stopped being a quadratic and
    // every comment about the bow is wrong.
    expect(apex.x).toBeCloseTo(control.x, 6);
    expect(apex.y).toBeCloseTo(((start.y + end.y) / 2 + control.y) / 2, 6);
    expect(Math.abs(apex.y - control.y)).toBeGreaterThan(10);
  });

  it("sits between the chord and the control point, never past either", () => {
    SPANS.forEach(([, start, end]) => {
      const chordY = (start.y + end.y) / 2;
      const apexY = edgeApexPoint(start, end).y;

      // World y decreases toward the camera, so the bow is a subtraction and
      // the apex is above the chord and below the control point.
      expect(apexY).toBeLessThan(chordY);
      expect(apexY).toBeGreaterThan(edgeControlPoint(start, end).y);
    });
  });
});
