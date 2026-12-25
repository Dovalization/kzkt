import { getNodeDisplayName } from "kzkt/design/display-name";

import { COLUMN_GAP } from "./auto-layout";
import { buildEdgeAttachments } from "./edge-attachments";
import { buildEdgePath, isTopOrBottom } from "./edge-geometry";
import { buildPlacedNodes } from "./layout";
import { CARD_SIZE } from "./node-geometry";
import { buildMiddleCut, findBalancedSplit, getUnbrokenWidth } from "./node-label-fit";

import type { EdgeAttachment } from "./edge-attachments";
import type { Point, WorldRect } from "./projection";
import type { Design, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** One drawing for every size: the caller scales this box, so the positions are the same everywhere. */
export const MINIATURE_BOX = { width: 380, height: 228 } as const;

/**
 * A crest has a size for each class of drawing, in box units. The row's drawing is small on
 * screen, so its crest is larger in the box than the preview's, where a name stands beside it.
 */
export const MINIATURE_CREST_RADIUS = { thumbnail: 17, preview: 15, card: 15 } as const;

export type MiniatureVariant = keyof typeof MINIATURE_CREST_RADIUS;

const NAME_FONT_SIZE = 11;
const NAME_MAX_WIDTH = 64;
/** The most that a line takes so that one long word, as "recommendation", is not cut. */
const NAME_WORD_MAX_WIDTH = 96;
const NAME_LINE_HEIGHT = NAME_FONT_SIZE * 1.2;
const NAME_GAP = 2;
/** IBM Plex Sans at 500 averages a little over half an em, so a name's box is a bound and not a measure. */
const GLYPH_WIDTH_PER_EM = 0.58;

/** The room around the drawing: one crest and its name, and no more. */
export const MINIATURE_MIN_CLEARANCE = {
  side: NAME_MAX_WIDTH / 2 + NAME_GAP,
  top: MINIATURE_CREST_RADIUS.thumbnail + NAME_GAP,
  bottom: MINIATURE_CREST_RADIUS.preview + NAME_GAP + NAME_LINE_HEIGHT * 2 + NAME_GAP,
} as const;

const REGION = {
  minX: MINIATURE_MIN_CLEARANCE.side,
  maxX: MINIATURE_BOX.width - MINIATURE_MIN_CLEARANCE.side,
  minY: MINIATURE_MIN_CLEARANCE.top,
  maxY: MINIATURE_BOX.height - MINIATURE_MIN_CLEARANCE.bottom,
};
/** A crest drawn at the board's own size would be a dot, so the miniature draws it this large in world units. */
const CREST_WORLD_RADIUS = 72;
/** No design is drawn larger than one three columns wide, so one node or two do not fill the box. */
const COLUMN_PITCH = CARD_SIZE.width + COLUMN_GAP;
const MAX_SCALE = (REGION.maxX - REGION.minX) / (COLUMN_PITCH * 2);

export interface MiniatureCrest {
  nodeId: string;
  componentId: string;
  centre: Point;
}

export interface MiniatureEdge {
  edgeId: string;
  points: Point[];
}

export interface MiniatureName {
  nodeId: string;
  /** One or two, broken as the board breaks a card's name. */
  lines: string[];
  /** The point of the first line's baseline that `textAnchor` names. */
  anchor: Point;
  textAnchor: "start" | "middle" | "end";
  lineHeightUnits: number;
}

/** In box units, with y growing down the box, as an SVG reads it. */
export interface Miniature {
  crests: MiniatureCrest[];
  edges: MiniatureEdge[];
  /** For the preview: each name in the first free place round its crest, and no name with none. */
  names: MiniatureName[];
  /** Below one when the design is dense: each class's crest and line shrink by it. */
  markShare: number;
  nameFontSizeUnits: number;
}

const getNameWidth = (text: string): number => text.length * NAME_FONT_SIZE * GLYPH_WIDTH_PER_EM;

/**
 * The ways to write a name, best first: whole on one line, whole on two lines, broken as the
 * board breaks a card's name, then cut on one line. A name takes the first that finds a free
 * place, so a way that needs more room never costs a node its name.
 */
const listNameForms = (name: string): string[][] => {
  const unbrokenWidth = getUnbrokenWidth(name, getNameWidth);
  const lineWidth = Math.max(NAME_MAX_WIDTH, Math.min(unbrokenWidth, NAME_WORD_MAX_WIDTH));
  const split = findBalancedSplit(name, getNameWidth);
  const wholeForms = [[name], ...(split ? [split] : [])].filter((lines) =>
    lines.every((line) => getNameWidth(line) <= lineWidth),
  );
  if (getNameWidth(name) <= NAME_MAX_WIDTH) return wholeForms;

  return [...wholeForms, [buildMiddleCut(name, getNameWidth, NAME_MAX_WIDTH)]];
};

/** The stub from a crest's centre to its card's port, square to the side the port is on. */
const buildCentreLink = (centre: Point, port: Point, side: EdgeSide): Point[] =>
  isTopOrBottom(side) ? [centre, { x: port.x, y: centre.y }] : [centre, { x: centre.x, y: port.y }];

const buildWorldEdgePath = (
  attachment: EdgeAttachment,
  fromCentre: Point,
  toCentre: Point,
): Point[] => [
  ...buildCentreLink(fromCentre, attachment.from, attachment.fromSide),
  ...buildEdgePath(attachment.from, attachment.to, attachment),
  ...buildCentreLink(toCentre, attachment.to, attachment.toSide).reverse(),
];

const getPointsBounds = (points: readonly Point[]): WorldRect => ({
  minX: Math.min(...points.map((point) => point.x)),
  maxX: Math.max(...points.map((point) => point.x)),
  minY: Math.min(...points.map((point) => point.y)),
  maxY: Math.max(...points.map((point) => point.y)),
});

const getScaleToFit = (bounds: WorldRect): number => {
  const spanWidth = bounds.maxX - bounds.minX;
  const spanHeight = bounds.maxY - bounds.minY;
  const widthScale = spanWidth > 0 ? (REGION.maxX - REGION.minX) / spanWidth : MAX_SCALE;
  const heightScale = spanHeight > 0 ? (REGION.maxY - REGION.minY) / spanHeight : MAX_SCALE;

  return Math.min(widthScale, heightScale, MAX_SCALE);
};

const isSamePoint = (left: Point, right: Point): boolean =>
  Math.abs(left.x - right.x) < 1e-6 && Math.abs(left.y - right.y) < 1e-6;

const removeRepeatedPoints = (points: readonly Point[]): Point[] =>
  points.filter((point, index) => {
    const previous = points[index - 1];
    return previous === undefined || !isSamePoint(previous, point);
  });

const isTouching = (left: WorldRect, right: WorldRect): boolean =>
  left.minX < right.maxX + NAME_GAP &&
  right.minX < left.maxX + NAME_GAP &&
  left.minY < right.maxY + NAME_GAP &&
  right.minY < left.maxY + NAME_GAP;

const isInsideBox = (rect: WorldRect): boolean =>
  rect.minX >= 0 &&
  rect.maxX <= MINIATURE_BOX.width &&
  rect.minY >= 0 &&
  rect.maxY <= MINIATURE_BOX.height;

const buildCrestRect = (centre: Point, radius: number): WorldRect => ({
  minX: centre.x - radius,
  maxX: centre.x + radius,
  minY: centre.y - radius,
  maxY: centre.y + radius,
});

const buildSegmentRects = (edge: MiniatureEdge): WorldRect[] =>
  edge.points.slice(1).map((end, index) => getPointsBounds([edge.points[index] ?? end, end]));

interface NamePlace {
  name: MiniatureName;
  rect: WorldRect;
}

/** Below, beside and above the crest, in the order a name tries them. */
const buildNamePlaces = (
  crest: MiniatureCrest,
  lines: string[],
  crestRadius: number,
): NamePlace[] => {
  const width = Math.max(...lines.map(getNameWidth));
  const height = NAME_LINE_HEIGHT * lines.length;
  const { x, y } = crest.centre;
  const reach = crestRadius + NAME_GAP;
  const sideTop = y - height / 2;
  const toPlace = (
    textAnchor: MiniatureName["textAnchor"],
    anchorX: number,
    rect: WorldRect,
  ): NamePlace => ({
    name: {
      nodeId: crest.nodeId,
      lines,
      anchor: { x: anchorX, y: rect.minY + NAME_FONT_SIZE },
      textAnchor,
      lineHeightUnits: NAME_LINE_HEIGHT,
    },
    rect,
  });

  return [
    toPlace("middle", x, {
      minX: x - width / 2,
      maxX: x + width / 2,
      minY: y + reach,
      maxY: y + reach + height,
    }),
    toPlace("start", x + reach, {
      minX: x + reach,
      maxX: x + reach + width,
      minY: sideTop,
      maxY: sideTop + height,
    }),
    toPlace("end", x - reach, {
      minX: x - reach - width,
      maxX: x - reach,
      minY: sideTop,
      maxY: sideTop + height,
    }),
    toPlace("middle", x, {
      minX: x - width / 2,
      maxX: x + width / 2,
      minY: y - reach - height,
      maxY: y - reach,
    }),
  ];
};

interface NameObstacles {
  crestRects: { nodeId: string; rect: WorldRect }[];
  edgeRects: WorldRect[];
}

/**
 * Names go top to bottom and left to right on the drawing, so the order of the nodes in the
 * file changes nothing. Each way of writing a name, in turn, takes its first place that is clear
 * of every crest, every name already placed and every edge, else its first place that is clear
 * of all but the edges. A name with no place in any way is left out.
 */
const placeNames = (
  placesByCrest: { crest: MiniatureCrest; forms: NamePlace[][] }[],
  obstacles: NameObstacles,
): MiniatureName[] => {
  const ordered = [...placesByCrest].sort(
    (left, right) =>
      left.crest.centre.y - right.crest.centre.y ||
      left.crest.centre.x - right.crest.centre.x ||
      left.crest.nodeId.localeCompare(right.crest.nodeId),
  );

  return ordered
    .reduce<NamePlace[]>((placed, { crest, forms }) => {
      const isClearOfMarks = (place: NamePlace): boolean =>
        isInsideBox(place.rect) &&
        obstacles.crestRects.every(
          ({ nodeId, rect }) => nodeId === crest.nodeId || !isTouching(place.rect, rect),
        ) &&
        placed.every((other) => !isTouching(place.rect, other.rect));
      const isClearOfEdges = (place: NamePlace): boolean =>
        obstacles.edgeRects.every((rect) => !isTouching(place.rect, rect));
      const [chosen] = forms.flatMap(
        (places) =>
          places.find((place) => isClearOfMarks(place) && isClearOfEdges(place)) ??
          places.find(isClearOfMarks) ??
          [],
      );

      return chosen ? [...placed, chosen] : placed;
    }, [])
    .map((place) => place.name);
};

const EMPTY_MINIATURE: Miniature = {
  crests: [],
  edges: [],
  names: [],
  markShare: 1,
  nameFontSizeUnits: NAME_FONT_SIZE,
};

/**
 * The design as one small drawing: a crest at each card's centre, and each edge on the route
 * the board draws, joined to the crests at its ends. Fitted to `MINIATURE_BOX` within its
 * margin and centred there. Positions, routes and names come from the board's own functions,
 * so a miniature cannot disagree with the board.
 */
export const buildMiniature = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Miniature => {
  const placedNodes = buildPlacedNodes(design);
  if (placedNodes.length === 0) return EMPTY_MINIATURE;

  const centreByNodeId = new Map(placedNodes.map(({ node, position }) => [node.id, position]));
  const attachments = buildEdgeAttachments(design, components);
  const worldEdges = design.edges.flatMap((edge) => {
    const attachment = attachments.get(edge.id);
    const fromCentre = centreByNodeId.get(edge.from.nodeId);
    const toCentre = centreByNodeId.get(edge.to.nodeId);
    const hasBothEnds =
      attachment !== undefined && fromCentre !== undefined && toCentre !== undefined;
    if (!hasBothEnds) return [];

    return [{ edgeId: edge.id, points: buildWorldEdgePath(attachment, fromCentre, toCentre) }];
  });

  const bounds = getPointsBounds([
    ...placedNodes.map(({ position }) => position),
    ...worldEdges.flatMap(({ points }) => points),
  ]);
  const scale = getScaleToFit(bounds);
  const worldMiddle = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
  const regionMiddle = { x: (REGION.minX + REGION.maxX) / 2, y: (REGION.minY + REGION.maxY) / 2 };
  // World y grows up the board, and an SVG's grows down the box.
  const toBoxPoint = (point: Point): Point => ({
    x: regionMiddle.x + (point.x - worldMiddle.x) * scale,
    y: regionMiddle.y - (point.y - worldMiddle.y) * scale,
  });

  const markShare = Math.min(1, (scale * CREST_WORLD_RADIUS) / MINIATURE_CREST_RADIUS.thumbnail);
  const nameCrestRadius = MINIATURE_CREST_RADIUS.preview * markShare;
  const crests = placedNodes.map(({ node, position }) => ({
    nodeId: node.id,
    componentId: node.componentId,
    centre: toBoxPoint(position),
  }));
  const edges = worldEdges.map(({ edgeId, points }) => ({
    edgeId,
    points: removeRepeatedPoints(points.map(toBoxPoint)),
  }));
  const placesByCrest = crests.map((crest) => ({
    crest,
    forms: listNameForms(getNodeDisplayName(crest.nodeId, design, components)).map((lines) =>
      buildNamePlaces(crest, lines, nameCrestRadius),
    ),
  }));

  return {
    crests,
    edges,
    names: placeNames(placesByCrest, {
      crestRects: crests.map(({ nodeId, centre }) => ({
        nodeId,
        rect: buildCrestRect(centre, nameCrestRadius),
      })),
      edgeRects: edges.flatMap(buildSegmentRects),
    }),
    markShare,
    nameFontSizeUnits: NAME_FONT_SIZE,
  };
};
