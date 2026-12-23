import { getNodeDisplayName } from "kzkt/design/display-name";

import { COLUMN_GAP } from "./auto-layout";
import { buildEdgeAttachments } from "./edge-attachments";
import { buildEdgePath, isTopOrBottom } from "./edge-geometry";
import { buildPlacedNodes } from "./layout";
import { CARD_SIZE } from "./node-geometry";
import { buildNodeLabelLines } from "./node-label-fit";

import type { EdgeAttachment } from "./edge-attachments";
import type { Point, WorldRect } from "./projection";
import type { Design, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** One drawing for every size: the caller scales this box, so the shape is 5 to 3 everywhere. */
export const MINIATURE_BOX = { width: 380, height: 228 } as const;

/** Room around the drawing, in box units. The bottom half of `y` is where a name goes. */
const PADDING = { x: 38, y: 50 };
const MAX_CREST_RADIUS = 19;
const MAX_EDGE_WIDTH = 3;
const NAME_FONT_SIZE = 11;
const NAME_MAX_WIDTH = 64;
const NAME_LINE_HEIGHT_RATIO = 1.2;
const NAME_GAP = 2;
/** IBM Plex Sans at 500 averages a little over half an em, so a name's box is a bound and not a measure. */
const GLYPH_WIDTH_PER_EM = 0.58;
/** A crest drawn at the board's own size would be a dot, so the miniature draws it this large in world units. */
const CREST_WORLD_RADIUS = 72;
/** No design is drawn larger than one three columns wide, so one node or two do not fill the box. */
const COLUMN_PITCH = CARD_SIZE.width + COLUMN_GAP;
const MAX_SCALE = (MINIATURE_BOX.width - PADDING.x * 2) / (COLUMN_PITCH * 2);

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
  /** The middle of the first line's baseline. */
  anchor: Point;
  lineHeightUnits: number;
}

/** In box units, with y growing down the box, as an SVG reads it. */
export interface Miniature {
  crests: MiniatureCrest[];
  edges: MiniatureEdge[];
  /** Only the names that touch no other name and no other crest. The padding keeps each inside the box. */
  names: MiniatureName[];
  crestRadius: number;
  edgeWidth: number;
  nameFontSizeUnits: number;
}

const getNameWidth = (text: string): number => text.length * NAME_FONT_SIZE * GLYPH_WIDTH_PER_EM;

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
  const availableWidth = MINIATURE_BOX.width - PADDING.x * 2;
  const availableHeight = MINIATURE_BOX.height - PADDING.y * 2;
  const spanWidth = bounds.maxX - bounds.minX;
  const spanHeight = bounds.maxY - bounds.minY;
  const widthScale = spanWidth > 0 ? availableWidth / spanWidth : MAX_SCALE;
  const heightScale = spanHeight > 0 ? availableHeight / spanHeight : MAX_SCALE;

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

const buildCrestRect = (centre: Point, radius: number): WorldRect => ({
  minX: centre.x - radius,
  maxX: centre.x + radius,
  minY: centre.y - radius,
  maxY: centre.y + radius,
});

interface NameCandidate {
  name: MiniatureName;
  rect: WorldRect;
}

const buildNameCandidate = (
  crest: MiniatureCrest,
  label: string,
  crestRadius: number,
): NameCandidate => {
  const lines = buildNodeLabelLines(label, getNameWidth, NAME_MAX_WIDTH);
  const halfWidth = Math.max(...lines.map(getNameWidth)) / 2;
  const lineHeightUnits = NAME_FONT_SIZE * NAME_LINE_HEIGHT_RATIO;
  const top = crest.centre.y + crestRadius + NAME_GAP;
  const baseline = top + NAME_FONT_SIZE;

  return {
    name: {
      nodeId: crest.nodeId,
      lines,
      anchor: { x: crest.centre.x, y: baseline },
      lineHeightUnits,
    },
    rect: {
      minX: crest.centre.x - halfWidth,
      maxX: crest.centre.x + halfWidth,
      minY: top,
      maxY: top + lineHeightUnits * lines.length,
    },
  };
};

/** Both names of a touching pair go, so which one stays never depends on the order of the nodes. */
const selectFreeNames = (
  candidates: readonly NameCandidate[],
  crests: readonly MiniatureCrest[],
  crestRadius: number,
): MiniatureName[] =>
  candidates
    .filter((candidate, index) => {
      const isTouchingName = candidates.some(
        (other, otherIndex) => otherIndex !== index && isTouching(candidate.rect, other.rect),
      );
      const isTouchingCrest = crests.some(
        (crest) =>
          crest.nodeId !== candidate.name.nodeId &&
          isTouching(candidate.rect, buildCrestRect(crest.centre, crestRadius)),
      );

      return !isTouchingName && !isTouchingCrest;
    })
    .map((candidate) => candidate.name);

const EMPTY_MINIATURE: Miniature = {
  crests: [],
  edges: [],
  names: [],
  crestRadius: MAX_CREST_RADIUS,
  edgeWidth: MAX_EDGE_WIDTH,
  nameFontSizeUnits: NAME_FONT_SIZE,
};

/**
 * The design as one small drawing: a crest at each card's centre, and each edge on the route
 * the board draws, joined to the crests at its ends. Fitted to `MINIATURE_BOX` and centred.
 * Positions, routes and names come from the board's own functions, so a miniature cannot
 * disagree with the board.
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
  const middle = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
  // World y grows up the board, and an SVG's grows down the box.
  const toBoxPoint = (point: Point): Point => ({
    x: MINIATURE_BOX.width / 2 + (point.x - middle.x) * scale,
    y: MINIATURE_BOX.height / 2 - (point.y - middle.y) * scale,
  });

  const crestRadius = Math.min(MAX_CREST_RADIUS, scale * CREST_WORLD_RADIUS);
  const crests = placedNodes.map(({ node, position }) => ({
    nodeId: node.id,
    componentId: node.componentId,
    centre: toBoxPoint(position),
  }));
  const nameCandidates = crests.map((crest) =>
    buildNameCandidate(crest, getNodeDisplayName(crest.nodeId, design, components), crestRadius),
  );

  return {
    crests,
    edges: worldEdges.map(({ edgeId, points }) => ({
      edgeId,
      points: removeRepeatedPoints(points.map(toBoxPoint)),
    })),
    names: selectFreeNames(nameCandidates, crests, crestRadius),
    crestRadius,
    edgeWidth: (MAX_EDGE_WIDTH * crestRadius) / MAX_CREST_RADIUS,
    nameFontSizeUnits: NAME_FONT_SIZE,
  };
};
