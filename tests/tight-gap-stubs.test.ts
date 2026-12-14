import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEndpointLookup, resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath, resolveCrossedStubs } from "@/board/edge-geometry";
import { getCardBounds } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * Two facing stubs that together are longer than the gap between the cards meet at the midpoint of
 * their ends, so the route never doubles back.
 */

const CARD_HEIGHT = 192;
const SIDEWAYS_OFFSET = 144;

const buildStackedDesign = (gapUnits: number): Design => ({
  title: "Stacked",
  nodes: [
    { id: "above", componentId: "app-server", replicas: 1 },
    { id: "below", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    { id: "down", from: { nodeId: "above" }, to: { nodeId: "below" }, mode: "sync", fanout: 1 },
  ],
  layout: {
    above: { x: 0, y: 0 },
    below: { x: SIDEWAYS_OFFSET, y: -(CARD_HEIGHT + gapUnits) },
  },
});

const drawDown = (gapUnits: number): Point[] => {
  const design = buildStackedDesign(gapUnits);
  const attachment = resolveEdgeAttachments(
    design,
    buildEndpointLookup(design, COMPONENT_REGISTRY),
  ).get("down");
  if (!attachment) throw new Error("the fixture lost its edge");

  return buildEdgePath(attachment.from, attachment.to, attachment);
};

describe("a Z between two stacked cards", () => {
  it.each([48, 72, 96])("never doubles back at a gap of %s", (gapUnits) => {
    const path = drawDown(gapUnits);
    const heights = path.map((point) => point.y);
    const isNeverRising = heights.every(
      (height, index) => height <= (heights[index - 1] ?? Infinity) + 1e-9,
    );

    expect(isNeverRising).toBe(true);
  });

  it.each([48, 72, 96])(
    "turns inside the gap of %s, below the card above and above the one below",
    (gapUnits) => {
      const path = drawDown(gapUnits);
      const design = buildStackedDesign(gapUnits);
      const aboveBottom = getCardBounds(design.layout?.above ?? { x: 0, y: 0 }).minY;
      const belowTop = getCardBounds(design.layout?.below ?? { x: 0, y: 0 }).maxY;
      const middleLeg = path.filter((point, index) => {
        const next = path[index + 1];
        return next !== undefined && next.y === point.y && next.x !== point.x;
      });

      expect(middleLeg.length).toBeGreaterThan(0);
      middleLeg.forEach((point) => {
        expect(point.y).toBeLessThanOrEqual(aboveBottom);
        expect(point.y).toBeGreaterThanOrEqual(belowTop);
      });
    },
  );
});

describe("the stubs of two facing ends", () => {
  const ends = {
    from: { x: 0, y: -96 },
    fromSide: "bottom",
    to: { x: 0, y: -168 },
    toSide: "top",
  } as const;

  it("keep their lengths when they fit the gap", () => {
    expect(resolveCrossedStubs({ ...ends, fromStub: 24, toStub: 24 })).toEqual({
      from: 24,
      to: 24,
    });
  });

  it("meet at the midpoint of their ends when they cross", () => {
    expect(resolveCrossedStubs({ ...ends, fromStub: 48, toStub: 48 })).toEqual({
      from: 36,
      to: 36,
    });
  });

  it("keep their lengths when the target lies behind the source", () => {
    const behind = { ...ends, to: { x: 0, y: 200 } };

    expect(resolveCrossedStubs({ ...behind, fromStub: 48, toStub: 48 })).toEqual({
      from: 48,
      to: 48,
    });
  });

  it("meet on the horizontal axis as well", () => {
    const sideways = {
      from: { x: 0, y: 0 },
      fromSide: "right",
      to: { x: 72, y: 0 },
      toSide: "left",
    } as const;

    expect(resolveCrossedStubs({ ...sideways, fromStub: 48, toStub: 48 })).toEqual({
      from: 36,
      to: 36,
    });
  });
});
