import { describe, expect, it } from "vitest";

import {
  distanceToEdge,
  EDGE_BADGE_RADIUS,
  EDGE_STYLE,
  edgeApexPoint,
  edgeControlPoint,
  edgeLabelAnchor,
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

/**
 * The apex, the mark row, the hover anchor and the hit test all walk a path —
 * and it has to be the path the renderer strokes.
 *
 * They took `(start, end)` and nothing else, so every one of them walked the
 * pre-anchor shape: out of the right, in through the left. On an edge that
 * leaves a card's TOP that is a different line, and the marks anchored to it
 * float clear of the edge they belong to. Measured on `checkout.fan-out`'s
 * `orders-ledger`: **143 world units**, further than a card is tall.
 */
describe("reading an edge that is not drawn left to right", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 300, y: -300 };
  const sides = { fromSide: "top", toSide: "right" } as const;

  it("puts the apex on the line the sides actually describe", () => {
    expect(distanceToEdge(start, end, edgeApexPoint(start, end, sides), sides)).toBeLessThan(0.5);
  });

  it("anchors the mark row there too", () => {
    expect(edgeMarkCentre(start, end, 0, sides)).toEqual(edgeApexPoint(start, end, sides));
  });

  /*
   * And the sides are what make the difference — the guard against this fix
   * being a no-op that keeps passing. Without them the apex is somewhere else
   * entirely, which is exactly what was on the board.
   */
  it("is a different point from the one the default shape gives", () => {
    const drifted = edgeApexPoint(start, end);
    const onLine = edgeApexPoint(start, end, sides);

    expect(Math.hypot(drifted.x - onLine.x, drifted.y - onLine.y)).toBeGreaterThan(
      EDGE_BADGE_RADIUS,
    );
  });
});

/**
 * Where an edge's own name sits.
 *
 * Beside the line rather than on it, which is the placement decision and the
 * one thing a test can hold still. The marks own the apex — slot 0 sits exactly
 * there, so a lone disc stays where a lone disc has always been — and a name
 * that shared the point would sit through whatever the edge is carrying.
 */
describe("edgeLabelAnchor", () => {
  const cases: [string, Point, Point][] = [
    ["a rightward edge", { x: 0, y: 0 }, { x: 300, y: 0 }],
    ["a downward edge", { x: 0, y: 0 }, { x: 0, y: -300 }],
    ["a diagonal", { x: 0, y: 0 }, { x: 300, y: -240 }],
  ];

  it.each(cases)("puts the name off the line — %s", (_name, start, end) => {
    expect(distanceToEdge(start, end, edgeLabelAnchor(start, end))).toBeGreaterThan(
      EDGE_BADGE_RADIUS,
    );
  });

  it.each(cases)("keeps it clear of the mark row — %s", (_name, start, end) => {
    const anchor = edgeLabelAnchor(start, end);

    [0, 1, 2].forEach((slot) => {
      const mark = edgeMarkCentre(start, end, slot);

      expect(Math.hypot(anchor.x - mark.x, anchor.y - mark.y)).toBeGreaterThan(EDGE_BADGE_RADIUS);
    });
  });

  /*
   * And it does not hop across its own edge. The side is whichever normal points
   * up on screen — a rule rather than a preference — so nudging a node a few
   * units must not flip a name to the other side of the line it names.
   */
  it("keeps the same side of the line as an endpoint moves", () => {
    const start = { x: 0, y: 0 };
    const sides = [-2, -1, 0, 1, 2].map((nudge) => {
      const end = { x: 300, y: nudge };
      const apex = edgeApexPoint(start, end);

      return Math.sign(edgeLabelAnchor(start, end).y - apex.y);
    });

    expect(new Set(sides).size).toBe(1);
  });
});
