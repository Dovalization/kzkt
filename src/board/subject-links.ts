import { type CoveredEdges } from "@/board/fit-to-design";
import { type PanelSide, type ScreenRect } from "@/board/picking";
import {
  buildProjector,
  type Camera,
  type Point,
  type ScreenSize,
  type WorldRect,
} from "@/board/projection";

import { buildEdgeAttachments, buildEndpointLookup } from "./edge-attachments";
import { EDGE_BADGE_RADIUS, getEdgeBadgeCentre } from "./edge-geometry";
import { getGroupBounds } from "./layout";
import { getCardBounds, getRectCentre } from "./node-geometry";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * A node, an edge or a group that the frame names and the user can point at.
 */
export type LinkedSubject =
  | { kind: "node"; nodeId: string }
  | { kind: "edge"; edgeId: string }
  | { kind: "group"; groupId: string };

/** The id of the node, the edge or the group, which is unique within its kind. */
export const getSubjectId = (subject: LinkedSubject): string => {
  if (subject.kind === "node") return subject.nodeId;
  return subject.kind === "edge" ? subject.edgeId : subject.groupId;
};

/** The subject of a kind with an id, the inverse of `getSubjectId`. */
export const toLinkedSubject = (kind: LinkedSubject["kind"], id: string): LinkedSubject => {
  if (kind === "node") return { kind, nodeId: id };
  return kind === "edge" ? { kind, edgeId: id } : { kind, groupId: id };
};

export const isSameSubject = (left: LinkedSubject, right: LinkedSubject): boolean =>
  left.kind === right.kind && getSubjectId(left) === getSubjectId(right);

/**
 * The corner of a group's panel that holds its name, in world units. A group can be larger than
 * the view, and its name is what identifies it on the board.
 */
const GROUP_NAME_CORNER = { width: 240, height: 48 };

/** What must be in view for a subject to count as on screen, and the point that a marker aims at. */
export interface SubjectAnchor {
  point: Point;
  rect: WorldRect;
}

/** A length in screen pixels. */
export type Pixels = number;

/** An angle in radians, as `Math.atan2` gives it. */
export type Radians = number;

export interface MarkerPlacement {
  point: Point;
  /** `atan2` in screen space with y down, from the middle of the view to the subject. */
  angle: Radians;
  /** The side of the marker that its card opens on: toward the middle of the view. */
  cardSide: PanelSide;
}

/** How far a marker stands in from the edge of the visible board, in screen pixels. */
const MARKER_INSET_PX = 20;

/**
 * What covers the board: the strip and the bottom panel, and the inspector over the right of it
 * when it is open. A cover that is not given is zero.
 */
export interface SubjectCover extends CoveredEdges {
  coveredRightPx?: Pixels | undefined;
}

/** The board minus the parts that the traffic strip, the bottom panel and the inspector cover. */
export const getVisibleRect = (screen: ScreenSize, covered: SubjectCover): ScreenRect => ({
  minX: 0,
  maxX: screen.width - (covered.coveredRightPx ?? 0),
  minY: covered.coveredTopPx,
  maxY: screen.height - covered.coveredBottomPx,
});

/**
 * For a node, the middle of the card and the whole card. For an edge, the point that its badges
 * start from and a square of the badge radius around it: the middle of an edge is where its discs
 * and its own panel are, and a long edge is often in part off screen, so its path is the wrong
 * thing to test. For a group, the corner that holds its name. `undefined` for a subject the design
 * does not hold.
 */
export const getSubjectAnchor = (
  subject: LinkedSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): SubjectAnchor | undefined => {
  if (subject.kind === "node") {
    const position = buildEndpointLookup(design, components)(subject.nodeId)?.position;
    if (!position) return undefined;

    const rect = getCardBounds(position);
    return { point: getRectCentre(rect), rect };
  }

  if (subject.kind === "group") {
    const group = design.groups?.find((candidate) => candidate.id === subject.groupId);
    const bounds = group && getGroupBounds(design, group);
    if (!bounds) return undefined;

    const rect = {
      minX: bounds.minX,
      maxX: Math.min(bounds.maxX, bounds.minX + GROUP_NAME_CORNER.width),
      minY: Math.max(bounds.minY, bounds.maxY - GROUP_NAME_CORNER.height),
      maxY: bounds.maxY,
    };
    return { point: getRectCentre(rect), rect };
  }

  const attachment = buildEdgeAttachments(design, components).get(subject.edgeId);
  if (!attachment) return undefined;

  const centre = getEdgeBadgeCentre(attachment.from, attachment.to, 0, attachment);
  return {
    point: centre,
    rect: {
      minX: centre.x - EDGE_BADGE_RADIUS,
      maxX: centre.x + EDGE_BADGE_RADIUS,
      minY: centre.y - EDGE_BADGE_RADIUS,
      maxY: centre.y + EDGE_BADGE_RADIUS,
    },
  };
};

const toScreenRect = (rect: WorldRect, camera: Camera, screen: ScreenSize): ScreenRect => {
  const projector = buildProjector(camera, screen);
  const corner = projector.project({ x: rect.minX, y: rect.minY });
  const opposite = projector.project({ x: rect.maxX, y: rect.maxY });

  return {
    minX: Math.min(corner.x, opposite.x),
    maxX: Math.max(corner.x, opposite.x),
    minY: Math.min(corner.y, opposite.y),
    maxY: Math.max(corner.y, opposite.y),
  };
};

/** The whole anchor rect, projected, lies inside what the covered edges leave visible. */
export const isSubjectInView = (
  anchor: SubjectAnchor,
  camera: Camera,
  screen: ScreenSize,
  covered: SubjectCover,
): boolean => {
  const shown = toScreenRect(anchor.rect, camera, screen);
  const visible = getVisibleRect(screen, covered);

  return (
    shown.minX >= visible.minX &&
    shown.maxX <= visible.maxX &&
    shown.minY >= visible.minY &&
    shown.maxY <= visible.maxY
  );
};

const getCardSide = (towardsMiddle: Point): PanelSide => {
  if (Math.abs(towardsMiddle.x) >= Math.abs(towardsMiddle.y)) {
    return towardsMiddle.x >= 0 ? "right" : "left";
  }
  return towardsMiddle.y >= 0 ? "bottom" : "top";
};

/**
 * Where a marker stands for a subject that is not in view: on the line from the middle of the
 * visible board to the subject's point, where that line leaves the visible board pulled in by
 * `MARKER_INSET_PX`. A subject exactly at the middle has no direction, and the marker points right.
 */
export const getMarkerPlacement = (
  anchor: SubjectAnchor,
  camera: Camera,
  screen: ScreenSize,
  covered: SubjectCover,
): MarkerPlacement => {
  const visible = getVisibleRect(screen, covered);
  const middle = {
    x: (visible.minX + visible.maxX) / 2,
    y: (visible.minY + visible.maxY) / 2,
  };
  const target = buildProjector(camera, screen).project(anchor.point);
  const direction = { x: target.x - middle.x, y: target.y - middle.y };

  const reachX = (visible.maxX - visible.minX) / 2 - MARKER_INSET_PX;
  const reachY = (visible.maxY - visible.minY) / 2 - MARKER_INSET_PX;
  const scaleX = direction.x === 0 ? Infinity : reachX / Math.abs(direction.x);
  const scaleY = direction.y === 0 ? Infinity : reachY / Math.abs(direction.y);
  const scale = Math.min(scaleX, scaleY);
  const hasDirection = Number.isFinite(scale);

  const point = hasDirection
    ? { x: middle.x + direction.x * scale, y: middle.y + direction.y * scale }
    : middle;

  return {
    point,
    angle: Math.atan2(direction.y, direction.x),
    cardSide: getCardSide({ x: -direction.x, y: -direction.y }),
  };
};

/** The two end cards of an edge, and their middle. */
const getEdgeEndsAnchor = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  edgeId: string,
): SubjectAnchor | undefined => {
  const edge = design.edges.find((candidate) => candidate.id === edgeId);
  if (!edge) return undefined;

  const lookup = buildEndpointLookup(design, components);
  const fromPosition = lookup(edge.from.nodeId)?.position;
  const toPosition = lookup(edge.to.nodeId)?.position;
  if (!fromPosition || !toPosition) return undefined;

  const fromCard = getCardBounds(fromPosition);
  const toCard = getCardBounds(toPosition);
  const rect = {
    minX: Math.min(fromCard.minX, toCard.minX),
    maxX: Math.max(fromCard.maxX, toCard.maxX),
    minY: Math.min(fromCard.minY, toCard.minY),
    maxY: Math.max(fromCard.maxY, toCard.maxY),
  };
  return { point: getRectCentre(rect), rect };
};

/** The anchor rect, projected, is no wider and no taller than what the covered edges leave. */
const canFitInView = (
  anchor: SubjectAnchor,
  camera: Camera,
  screen: ScreenSize,
  covered: SubjectCover,
): boolean => {
  const shown = toScreenRect(anchor.rect, camera, screen);
  const visible = getVisibleRect(screen, covered);

  return (
    shown.maxX - shown.minX <= visible.maxX - visible.minX &&
    shown.maxY - shown.minY <= visible.maxY - visible.minY
  );
};

/**
 * What a click on a link brings into view. For an edge, its two end cards when they fit at this
 * zoom, so that the node at an end does not stop under the inspector. Otherwise the subject's
 * anchor, as the marker uses it.
 */
export const getRevealAnchor = (
  subject: LinkedSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  camera: Camera,
  screen: ScreenSize,
  covered: SubjectCover,
): SubjectAnchor | undefined => {
  const anchor = getSubjectAnchor(subject, design, components);
  if (!anchor || subject.kind !== "edge") return anchor;

  const ends = getEdgeEndsAnchor(design, components, subject.edgeId);
  return ends && canFitInView(ends, camera, screen, covered) ? ends : anchor;
};

/**
 * The camera with the anchor point at the middle of the visible board, at the zoom it had. A
 * subject already in view gets the same camera object back: a click on a name that is on screen
 * moves nothing, and a zoom change on a click is a surprise.
 */
export const buildRevealedCamera = (
  camera: Camera,
  anchor: SubjectAnchor,
  screen: ScreenSize,
  covered: SubjectCover,
): Camera => {
  if (isSubjectInView(anchor, camera, screen, covered)) return camera;

  const visible = getVisibleRect(screen, covered);
  const wantedAt = { x: (visible.minX + visible.maxX) / 2, y: (visible.minY + visible.maxY) / 2 };
  const scale = buildProjector(camera, screen).getScaleAt(anchor.point);

  return {
    ...camera,
    focusX: anchor.point.x - (wantedAt.x - screen.width / 2) / scale,
    focusY: anchor.point.y + (wantedAt.y - screen.height / 2) / scale,
  };
};
