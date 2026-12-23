import { describe, expect, it } from "vitest";

import { DETAIL_TIER_ZOOM } from "@/board/detail-tier";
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

describe("an open traffic strip and the tier that draws figures", () => {
  const getZoom = (screenHeightPx: number, coveredTopPx: number): number => {
    const camera = buildFittedCamera(
      DEFAULT_CAMERA,
      design,
      { width: 1600, height: screenHeightPx },
      { coveredTopPx, coveredBottomPx: 0 },
    );
    if (!camera) throw new Error("a design of three nodes should fit");
    return camera.zoom;
  };

  it("stops zooming out at the figures tier when the design fits without the strip at it", () => {
    const crossingHeightPx = 860;
    expect(getZoom(crossingHeightPx, 0)).toBeGreaterThan(DETAIL_TIER_ZOOM.reading);

    const camera = buildFittedCamera(
      DEFAULT_CAMERA,
      design,
      { width: 1600, height: crossingHeightPx },
      { coveredTopPx: STRIP_PX, coveredBottomPx: 0 },
    );
    const bounds = getDesignExtentBounds(design);
    if (!camera || !bounds) throw new Error("a design of three nodes should fit");

    const projector = buildProjector(camera, { width: 1600, height: crossingHeightPx });
    const bottomPx = Math.max(
      projector.project({ x: bounds.minX, y: bounds.minY }).y,
      projector.project({ x: bounds.maxX, y: bounds.maxY }).y,
    );
    expect(camera.zoom).toBeCloseTo(DETAIL_TIER_ZOOM.reading, 5);
    expect(bottomPx).toBeLessThanOrEqual(crossingHeightPx);
  });

  it("keeps the top of the design under the strip when the clamp leaves it no room", () => {
    const crossingHeightPx = 860;
    const camera = buildFittedCamera(
      DEFAULT_CAMERA,
      design,
      { width: 1600, height: crossingHeightPx },
      { coveredTopPx: STRIP_PX, coveredBottomPx: 0 },
    );
    const bounds = getDesignExtentBounds(design);
    if (!camera || !bounds) throw new Error("a design of three nodes should fit");

    const projector = buildProjector(camera, { width: 1600, height: crossingHeightPx });
    const topPx = Math.min(
      projector.project({ x: bounds.minX, y: bounds.minY }).y,
      projector.project({ x: bounds.maxX, y: bounds.maxY }).y,
    );
    expect(topPx).toBeLessThan(STRIP_PX);
  });

  it("fits below the strip as before when the design is already past the tier without it", () => {
    const smallHeightPx = 800;
    expect(getZoom(smallHeightPx, 0)).toBeLessThan(DETAIL_TIER_ZOOM.reading);
    expect(getZoom(smallHeightPx, STRIP_PX)).toBeLessThan(getZoom(smallHeightPx, 0));
  });

  it("fits below the strip as before when the fit stays at the tier or above", () => {
    const tallHeightPx = 1200;
    expect(getZoom(tallHeightPx, STRIP_PX)).toBeGreaterThan(DETAIL_TIER_ZOOM.reading);
    expect(getZoom(tallHeightPx, STRIP_PX)).toBeLessThan(getZoom(tallHeightPx, 0));
  });
});
