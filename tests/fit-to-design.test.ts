import { describe, expect, it } from "vitest";

import { buildFittedCamera } from "@/board/fit-to-design";
import { getDesignExtentBounds } from "@/board/layout";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { Design } from "kzkt/design/design";

const design: Design = {
  title: "Fit",
  nodes: [
    { id: "a", componentId: "client", replicas: 1 },
    { id: "b", componentId: "app-server", replicas: 1 },
    { id: "c", componentId: "app-server", replicas: 1 },
  ],
  edges: [],
  layout: { a: { x: 0, y: 0 }, b: { x: 800, y: -400 }, c: { x: 800, y: 400 } },
};

const SCREEN = { width: 1024, height: 651 };
const STRIP_PX = 121;
const PANEL_PX = 150;

const getFittedEdges = (topPx: number, bottomPx: number) => {
  const camera = buildFittedCamera(DEFAULT_CAMERA, design, SCREEN, {
    coveredTopPx: topPx,
    coveredBottomPx: bottomPx,
  });
  const bounds = getDesignExtentBounds(design);
  if (!camera || !bounds) throw new Error("a design of three nodes should fit");

  const projector = buildProjector(camera, SCREEN);
  const corners = [
    projector.project({ x: bounds.minX, y: bounds.minY }),
    projector.project({ x: bounds.maxX, y: bounds.maxY }),
  ];
  return {
    topPx: Math.min(...corners.map((corner) => corner.y)),
    bottomPx: Math.max(...corners.map((corner) => corner.y)),
  };
};

describe("framing a design under what covers the board", () => {
  it("keeps the top row of nodes below an open traffic strip", () => {
    const framed = getFittedEdges(STRIP_PX, 0);

    expect(framed.topPx).toBeGreaterThanOrEqual(STRIP_PX);
    expect(framed.bottomPx).toBeLessThanOrEqual(SCREEN.height);
  });

  it("keeps the whole design between the strip and the bottom panel", () => {
    const framed = getFittedEdges(STRIP_PX, PANEL_PX);

    expect(framed.topPx).toBeGreaterThanOrEqual(STRIP_PX);
    expect(framed.bottomPx).toBeLessThanOrEqual(SCREEN.height - PANEL_PX);
  });

  it("uses the whole board when nothing covers it", () => {
    const framed = getFittedEdges(0, 0);

    expect(framed.topPx).toBeLessThan(STRIP_PX);
  });

  it("leaves the camera alone for one node", () => {
    const [first] = design.nodes;
    if (!first) throw new Error("the design has nodes");

    expect(
      buildFittedCamera(DEFAULT_CAMERA, { ...design, nodes: [first] }, SCREEN, {
        coveredTopPx: STRIP_PX,
        coveredBottomPx: 0,
      }),
    ).toBeNull();
  });
});
