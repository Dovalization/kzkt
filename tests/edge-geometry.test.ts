import { describe, expect, it } from "vitest";

import {
  distanceToEdge,
  EDGE_STYLE,
  edgeApexPoint,
  edgeControlPoint,
  edgeMarkCentre,
  edgePath,
} from "@/board/edge-geometry";

import type { Point } from "@/board/projection";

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

/*
 * These pin a property of the BOW: a quadratic's control point does not lie on
 * its own curve, so the apex has to be sampled rather than taken from it. An
 * orthogonal edge has no control point at all, so the block describes a style
 * rather than an invariant and is skipped when that style is not the one
 * drawn. `EDGE_STYLE` is a constant while orthogonal is an experiment; when it
 * settles, one of these two blocks is the one that survives.
 */
describe.skipIf(EDGE_STYLE !== "bezier")("edgeApexPoint, as a bow", () => {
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

/**
 * What has to hold for ANY path shape, and therefore what a style change must
 * not break. `edgePath` is the one representation the stroke, the dashes, the
 * apex and the hit test all read, so these are the properties every consumer
 * is entitled to assume.
 */
describe("edgePath", () => {
  const cases: [string, Point, Point][] = [
    ["a forward hop", { x: 0, y: 0 }, { x: 300, y: 0 }],
    ["a drop to a lower row", { x: 0, y: 0 }, { x: 300, y: -168 }],
    ["a backward edge", { x: 400, y: 0 }, { x: 0, y: 40 }],
  ];

  it.each(cases)("starts and ends on its ports — %s", (_name, start, end) => {
    const path = edgePath(start, end);

    expect(path[0]).toEqual(start);
    expect(path[path.length - 1]).toEqual(end);
  });

  /*
   * The apex is what every mark, the panel and the hover anchor to. If it drifts
   * off the line, all three point at empty board.
   */
  it.each(cases)("puts the apex ON the drawn line — %s", (_name, start, end) => {
    expect(distanceToEdge(start, end, edgeApexPoint(start, end))).toBeLessThan(0.5);
  });

  it.each(cases)("finds every vertex to be on the line — %s", (_name, start, end) => {
    edgePath(start, end).forEach((vertex) => {
      expect(distanceToEdge(start, end, vertex)).toBeLessThan(0.5);
    });
  });

  // Slot 0 is the apex itself, which is what keeps a lone mark where a lone
  // mark has always sat regardless of how many join it.
  it("anchors the mark row at the apex", () => {
    const [start, end] = [
      { x: 0, y: 0 },
      { x: 300, y: -168 },
    ];

    expect(edgeMarkCentre(start, end, 0)).toEqual(edgeApexPoint(start, end));
  });
});
