import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { getGroupBounds } from "@/board/layout";
import { CARD_SIZE } from "@/board/node-geometry";
import { buildProjector, DEFAULT_CAMERA, type Point } from "@/board/projection";
import {
  buildRevealedCamera,
  getMarkerPlacement,
  getRevealAnchor,
  getSubjectAnchor,
  getVisibleRect,
  isSameSubject,
  isSubjectInView,
  type LinkedSubject,
  type SubjectAnchor,
  type SubjectCover,
} from "@/board/subject-links";

import type { Camera, ScreenSize } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * Where a name in the frame points on the board: whether the subject is in view, where a marker
 * stands for one that is not, and the camera that brings one into view.
 *
 * At the default camera the zoom is 1 and the focus is the world origin, so a world point (x, y)
 * is at screen (width / 2 + x, height / 2 - y).
 */

const SCREEN: ScreenSize = { width: 1000, height: 700 };
const NO_COVER = { coveredTopPx: 0, coveredBottomPx: 0 };
const STRIP_PX = 120;
const PANEL_PX = 150;
const HALF_CARD = CARD_SIZE.width / 2;
const MARKER_INSET_PX = 20;
const INSPECTOR_PX = 360;

const buildDesign = (
  layout: NonNullable<Design["layout"]>,
  edges: Design["edges"] = [],
): Design => ({
  title: "Links",
  nodes: Object.keys(layout).map((id) => ({ id, componentId: "app-server", replicas: 1 })),
  edges,
  layout,
});

const getNodeAnchor = ({ x, y }: Point): SubjectAnchor => {
  const subject: LinkedSubject = { kind: "node", nodeId: "n" };
  const anchor = getSubjectAnchor(subject, buildDesign({ n: { x, y } }), COMPONENT_REGISTRY);
  if (!anchor) throw new Error("the design holds n");
  return anchor;
};

const LONG_EDGE: Design["edges"] = [
  { id: "n-m", from: { nodeId: "n" }, to: { nodeId: "m" }, mode: "sync", fanout: 1 },
];

const getEdgeAnchor = (from: Point, to: Point): SubjectAnchor => {
  const subject: LinkedSubject = { kind: "edge", edgeId: "n-m" };
  const anchor = getSubjectAnchor(
    subject,
    buildDesign({ n: { x: from.x, y: from.y }, m: { x: to.x, y: to.y } }, LONG_EDGE),
    COMPONENT_REGISTRY,
  );
  if (!anchor) throw new Error("the design holds n-m");
  return anchor;
};

const toScreen = (world: Point, camera: Camera = DEFAULT_CAMERA): Point =>
  buildProjector(camera, SCREEN).project(world);

describe("the same subject", () => {
  it("is a node with the same id, or an edge with the same id", () => {
    expect(isSameSubject({ kind: "node", nodeId: "a" }, { kind: "node", nodeId: "a" })).toBe(true);
    expect(isSameSubject({ kind: "edge", edgeId: "a" }, { kind: "edge", edgeId: "a" })).toBe(true);
  });

  it("is a group with the same id, and not a node with the group's id", () => {
    expect(isSameSubject({ kind: "group", groupId: "a" }, { kind: "group", groupId: "a" })).toBe(
      true,
    );
    expect(isSameSubject({ kind: "group", groupId: "a" }, { kind: "node", nodeId: "a" })).toBe(
      false,
    );
  });

  it("is not another id, and not a node for an edge", () => {
    expect(isSameSubject({ kind: "node", nodeId: "a" }, { kind: "node", nodeId: "b" })).toBe(false);
    expect(isSameSubject({ kind: "edge", edgeId: "a" }, { kind: "edge", edgeId: "b" })).toBe(false);
    expect(isSameSubject({ kind: "node", nodeId: "a" }, { kind: "edge", edgeId: "a" })).toBe(false);
    expect(isSameSubject({ kind: "edge", edgeId: "a" }, { kind: "node", nodeId: "a" })).toBe(false);
  });
});

describe("what the board leaves visible", () => {
  it("is the screen without the strip on top and the panel at the bottom", () => {
    expect(getVisibleRect(SCREEN, { coveredTopPx: STRIP_PX, coveredBottomPx: PANEL_PX })).toEqual({
      minX: 0,
      maxX: 1000,
      minY: STRIP_PX,
      maxY: 700 - PANEL_PX,
    });
  });
});

describe("what the inspector leaves visible", () => {
  it("takes the inspector off the right of the board, and none when it is not given", () => {
    const withInspector = getVisibleRect(SCREEN, { ...NO_COVER, coveredRightPx: INSPECTOR_PX });

    expect(withInspector.maxX).toBe(1000 - INSPECTOR_PX);
    expect(getVisibleRect(SCREEN, NO_COVER).maxX).toBe(1000);
  });
});

describe("the anchor of a subject", () => {
  it("is the middle and the whole card for a node", () => {
    const anchor = getNodeAnchor({ x: 300, y: -200 });

    expect(anchor.point).toEqual({ x: 300, y: -200 });
    expect(anchor.rect).toEqual({
      minX: 300 - HALF_CARD,
      maxX: 300 + HALF_CARD,
      minY: -200 - CARD_SIZE.height / 2,
      maxY: -200 + CARD_SIZE.height / 2,
    });
  });

  it("is a square around the start of the badge row for an edge", () => {
    const anchor = getEdgeAnchor({ x: -400, y: 0 }, { x: 400, y: 0 });

    expect(anchor.rect.maxX - anchor.rect.minX).toBe(22);
    expect(anchor.rect.maxY - anchor.rect.minY).toBe(22);
    expect((anchor.rect.minX + anchor.rect.maxX) / 2).toBeCloseTo(anchor.point.x, 10);
    expect((anchor.rect.minY + anchor.rect.maxY) / 2).toBeCloseTo(anchor.point.y, 10);
    expect(anchor.point.x).toBeGreaterThan(-400);
    expect(anchor.point.x).toBeLessThan(400);
  });

  it("is the corner that holds the name for a group", () => {
    const wide = {
      ...buildDesign({ n: { x: 0, y: 0 }, m: { x: 2000, y: -1500 } }),
      groups: [{ id: "g", label: "Zone", tags: [], childIds: ["n", "m"] }],
    };
    const [group] = wide.groups;
    const bounds = group && getGroupBounds(wide, group);
    const anchor = getSubjectAnchor({ kind: "group", groupId: "g" }, wide, COMPONENT_REGISTRY);
    if (!bounds || !anchor) throw new Error("the design holds g");

    expect(anchor.rect.minX).toBe(bounds.minX);
    expect(anchor.rect.maxY).toBe(bounds.maxY);
    expect(anchor.rect.maxX - anchor.rect.minX).toBe(240);
    expect(anchor.rect.maxY - anchor.rect.minY).toBe(48);
  });

  it("is nothing for a subject the design does not hold", () => {
    const design = buildDesign({ n: { x: 0, y: 0 } });

    expect(
      getSubjectAnchor({ kind: "node", nodeId: "gone" }, design, COMPONENT_REGISTRY),
    ).toBeUndefined();
    expect(
      getSubjectAnchor({ kind: "edge", edgeId: "gone" }, design, COMPONENT_REGISTRY),
    ).toBeUndefined();
    expect(
      getSubjectAnchor({ kind: "group", groupId: "gone" }, design, COMPONENT_REGISTRY),
    ).toBeUndefined();
  });
});

describe("a node in view", () => {
  const isInView = (position: Point, covered: SubjectCover = NO_COVER) =>
    isSubjectInView(getNodeAnchor(position), DEFAULT_CAMERA, SCREEN, covered);

  it("is in view when the whole face is", () => {
    expect(isInView({ x: 0, y: 0 })).toBe(true);
  });

  it("is not in view with half of its face past the left or the right of the board", () => {
    expect(isInView({ x: -500, y: 0 })).toBe(false);
    expect(isInView({ x: 500, y: 0 })).toBe(false);
  });

  it("is not in view with half of its face past the top or the bottom of the board", () => {
    expect(isInView({ x: 0, y: 350 })).toBe(false);
    expect(isInView({ x: 0, y: -350 })).toBe(false);
  });

  it("is in view with its face against the edge, and not one pixel past it", () => {
    expect(isInView({ x: 500 - HALF_CARD, y: 0 })).toBe(true);
    expect(isInView({ x: 500 - HALF_CARD + 1, y: 0 })).toBe(false);
  });

  it("is not in view when the inspector covers part of its face", () => {
    const nearTheInspector = { x: 500 - INSPECTOR_PX - HALF_CARD, y: 0 };
    const underTheInspector = { x: 500 - INSPECTOR_PX, y: 0 };
    const withInspector = { ...NO_COVER, coveredRightPx: INSPECTOR_PX };

    expect(isInView(nearTheInspector, withInspector)).toBe(true);
    expect(isInView(underTheInspector)).toBe(true);
    expect(isInView(underTheInspector, withInspector)).toBe(false);
  });

  it("is not in view when the bottom panel covers part of its face", () => {
    const lowOnTheBoard = { x: 0, y: -(350 - PANEL_PX - HALF_CARD + 30) };

    expect(isInView(lowOnTheBoard)).toBe(true);
    expect(isInView(lowOnTheBoard, { coveredTopPx: 0, coveredBottomPx: PANEL_PX })).toBe(false);
  });

  it("is not in view when the strip covers part of its face", () => {
    const highOnTheBoard = { x: 0, y: 350 - STRIP_PX - HALF_CARD + 30 };

    expect(isInView(highOnTheBoard)).toBe(true);
    expect(isInView(highOnTheBoard, { coveredTopPx: STRIP_PX, coveredBottomPx: 0 })).toBe(false);
  });
});

describe("an edge in view", () => {
  const isInView = (from: Point, to: Point) =>
    isSubjectInView(getEdgeAnchor(from, to), DEFAULT_CAMERA, SCREEN, NO_COVER);

  it("is in view when its middle is, though both of its ends are far off the board", () => {
    expect(isInView({ x: -1800, y: 0 }, { x: 1800, y: 0 })).toBe(true);
  });

  it("is not in view when its middle is off the board, though one end is in view", () => {
    expect(isInView({ x: 0, y: 0 }, { x: 2400, y: 0 })).toBe(false);
  });
});

describe("the marker for a subject that is not in view", () => {
  const placeNodeAt = (position: Point, covered: SubjectCover = NO_COVER) =>
    getMarkerPlacement(getNodeAnchor(position), DEFAULT_CAMERA, SCREEN, covered);

  const MIDDLE = { x: 500, y: 350 };

  it.each([
    ["right", { x: 2000, y: 0 }, 0, "left"],
    ["left", { x: -2000, y: 0 }, Math.PI, "right"],
    ["above", { x: 0, y: 2000 }, -Math.PI / 2, "bottom"],
    ["below", { x: 0, y: -2000 }, Math.PI / 2, "top"],
    ["up and to the right", { x: 2000, y: 2000 }, -Math.PI / 4, "left"],
    ["up and to the left", { x: -2000, y: 2000 }, (-3 * Math.PI) / 4, "right"],
    ["down and to the right", { x: 2000, y: -2000 }, Math.PI / 4, "left"],
    ["down and to the left", { x: -2000, y: -2000 }, (3 * Math.PI) / 4, "right"],
  ])("points %s, with its card toward the middle", (_direction, position, angle, cardSide) => {
    const placement = placeNodeAt(position);

    expect(placement.angle).toBeCloseTo(angle, 10);
    expect(placement.cardSide).toBe(cardSide);
  });

  it("stands the inset in from the side that the line leaves by", () => {
    expect(placeNodeAt({ x: 2000, y: 0 }).point).toEqual({
      x: 1000 - MARKER_INSET_PX,
      y: MIDDLE.y,
    });
    expect(placeNodeAt({ x: -2000, y: 0 }).point).toEqual({ x: MARKER_INSET_PX, y: MIDDLE.y });
    expect(placeNodeAt({ x: 0, y: 2000 }).point).toEqual({ x: MIDDLE.x, y: MARKER_INSET_PX });
    expect(placeNodeAt({ x: 0, y: -2000 }).point).toEqual({
      x: MIDDLE.x,
      y: 700 - MARKER_INSET_PX,
    });
  });

  it("stands in a corner for a subject on the diagonal of a square board", () => {
    const square: ScreenSize = { width: 700, height: 700 };
    const placement = getMarkerPlacement(
      getNodeAnchor({ x: 4000, y: 4000 }),
      DEFAULT_CAMERA,
      square,
      NO_COVER,
    );

    expect(placement.point.x).toBeCloseTo(700 - MARKER_INSET_PX, 10);
    expect(placement.point.y).toBeCloseTo(MARKER_INSET_PX, 10);
  });

  it("stays on the line from the middle of the view to the subject", () => {
    const placement = placeNodeAt({ x: 1500, y: 450 });
    const subject = toScreen({ x: 1500, y: 450 });

    const along = (placement.point.y - MIDDLE.y) / (placement.point.x - MIDDLE.x);
    expect(along).toBeCloseTo((subject.y - MIDDLE.y) / (subject.x - MIDDLE.x), 10);
  });

  it("stands inside what the strip and the panel leave, at the inset", () => {
    const covered = { coveredTopPx: STRIP_PX, coveredBottomPx: PANEL_PX };

    const above = placeNodeAt({ x: 0, y: 3000 }, covered);
    const below = placeNodeAt({ x: 0, y: -3000 }, covered);

    expect(above.point.x).toBeCloseTo(MIDDLE.x, 10);
    expect(above.point.y).toBeCloseTo(STRIP_PX + MARKER_INSET_PX, 10);
    expect(below.point.x).toBeCloseTo(MIDDLE.x, 10);
    expect(below.point.y).toBeCloseTo(700 - PANEL_PX - MARKER_INSET_PX, 10);
  });

  it("measures the direction from the middle of what is left, not of the screen", () => {
    const covered = { coveredTopPx: STRIP_PX, coveredBottomPx: PANEL_PX };
    const visibleMiddleY = (STRIP_PX + (700 - PANEL_PX)) / 2;
    const level = toScreen({ x: 2000, y: 350 - visibleMiddleY });

    const placement = placeNodeAt({ x: 2000, y: 350 - visibleMiddleY }, covered);

    expect(level.y).toBeCloseTo(visibleMiddleY, 10);
    expect(placement.angle).toBeCloseTo(0, 10);
    expect(placement.point.y).toBeCloseTo(visibleMiddleY, 10);
  });

  it("stands in from the inspector, at the edge of what is left of the board", () => {
    const covered = { ...NO_COVER, coveredRightPx: INSPECTOR_PX };
    const placement = placeNodeAt({ x: 2000, y: 0 }, covered);

    expect(placement.point.x).toBeCloseTo(1000 - INSPECTOR_PX - MARKER_INSET_PX, 10);
    expect(placement.point.y).toBeCloseTo(350, 10);
  });

  it("points right when the subject is exactly at the middle of the view", () => {
    const placement = getMarkerPlacement(
      { point: { x: 0, y: 0 }, rect: { minX: -1, maxX: 1, minY: -1, maxY: 1 } },
      DEFAULT_CAMERA,
      SCREEN,
      NO_COVER,
    );

    expect(placement.angle).toBe(0);
    expect(placement.point).toEqual(MIDDLE);
  });
});

describe("the camera that reveals a subject", () => {
  const camera: Camera = { focusX: 40, focusY: -30, zoom: 0.8 };
  const covered = { coveredTopPx: STRIP_PX, coveredBottomPx: PANEL_PX };

  it("keeps the zoom, so a click does not change how much of the board is in view", () => {
    const revealed = buildRevealedCamera(
      camera,
      getNodeAnchor({ x: 3000, y: 1200 }),
      SCREEN,
      covered,
    );

    expect(revealed.zoom).toBe(0.8);
  });

  it("puts the anchor point at the middle of what the strip and the panel leave", () => {
    const anchor = getNodeAnchor({ x: 3000, y: 1200 });

    const revealed = buildRevealedCamera(camera, anchor, SCREEN, covered);

    const shown = toScreen(anchor.point, revealed);
    expect(shown.x).toBeCloseTo(500, 8);
    expect(shown.y).toBeCloseTo((STRIP_PX + (700 - PANEL_PX)) / 2, 8);
  });

  it("centres the anchor in what the inspector leaves, so a click does not land it under the panel", () => {
    const anchor = getNodeAnchor({ x: 3000, y: 1200 });
    const withInspector = { ...covered, coveredRightPx: INSPECTOR_PX };

    const revealed = buildRevealedCamera(camera, anchor, SCREEN, withInspector);

    expect(toScreen(anchor.point, revealed).x).toBeCloseTo((1000 - INSPECTOR_PX) / 2, 8);
    expect(isSubjectInView(anchor, revealed, SCREEN, withInspector)).toBe(true);
  });

  it("brings an edge into view by its middle", () => {
    const anchor = getEdgeAnchor({ x: 0, y: 0 }, { x: 5000, y: -2000 });

    const revealed = buildRevealedCamera(camera, anchor, SCREEN, covered);

    expect(isSubjectInView(anchor, revealed, SCREEN, covered)).toBe(true);
  });

  it("gives the same camera back when the subject is in view", () => {
    const anchor = getNodeAnchor({ x: 40, y: -30 });

    expect(buildRevealedCamera(camera, anchor, SCREEN, covered)).toBe(camera);
  });

  it("moves a subject that is only half in view, because half is not in view", () => {
    const anchor = getNodeAnchor({ x: 500, y: 0 });

    const revealed = buildRevealedCamera(DEFAULT_CAMERA, anchor, SCREEN, NO_COVER);

    expect(revealed).not.toBe(DEFAULT_CAMERA);
    expect(isSubjectInView(anchor, revealed, SCREEN, NO_COVER)).toBe(true);
  });
});

describe("what a click on an edge's link brings into view", () => {
  const withInspector = { ...NO_COVER, coveredRightPx: INSPECTOR_PX };
  const edge: LinkedSubject = { kind: "edge", edgeId: "n-m" };

  const revealEdge = (from: Point, to: Point) => {
    const design = buildDesign({ n: { ...from }, m: { ...to } }, LONG_EDGE);
    const anchor = getRevealAnchor(
      edge,
      design,
      COMPONENT_REGISTRY,
      DEFAULT_CAMERA,
      SCREEN,
      withInspector,
    );
    if (!anchor) throw new Error("the design holds n-m");
    return buildRevealedCamera(DEFAULT_CAMERA, anchor, SCREEN, withInspector);
  };

  it("shows both ends of a short edge, where its badge alone would leave the target under the inspector", () => {
    const from = { x: -300, y: 0 };
    const to = { x: 100, y: 0 };
    expect(isSubjectInView(getEdgeAnchor(from, to), DEFAULT_CAMERA, SCREEN, withInspector)).toBe(
      true,
    );
    expect(isSubjectInView(getNodeAnchor(to), DEFAULT_CAMERA, SCREEN, withInspector)).toBe(false);

    const revealed = revealEdge(from, to);

    expect(isSubjectInView(getNodeAnchor(from), revealed, SCREEN, withInspector)).toBe(true);
    expect(isSubjectInView(getNodeAnchor(to), revealed, SCREEN, withInspector)).toBe(true);
  });

  it("brings a long edge into view by its middle, since its ends do not fit at this zoom", () => {
    const from = { x: 0, y: 0 };
    const to = { x: 5000, y: -2000 };

    const revealed = revealEdge(from, to);

    expect(isSubjectInView(getEdgeAnchor(from, to), revealed, SCREEN, withInspector)).toBe(true);
    const isEachEndInView = [from, to].every((end) => {
      const endAnchor = {
        point: end,
        rect: { minX: end.x, maxX: end.x, minY: end.y, maxY: end.y },
      };
      return isSubjectInView(endAnchor, revealed, SCREEN, withInspector);
    });
    expect(isEachEndInView).toBe(false);
  });
});
