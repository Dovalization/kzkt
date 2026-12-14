import { GRID_STEP } from "./grid";
import { getFooterDrop } from "./node-frame";
import { CREST_RISE } from "./node-geometry";

import type { EdgeSides } from "./edge-attachments";
import type { Point, WorldRect } from "./projection";
import type { EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Where an edge runs, on the ground.
 *
 * Shared by the renderer and the hit test for the same reason node geometry is:
 * a curve you can see and a curve you can click have to be the same curve, and
 * two modules each deriving it would drift by a few world units and never be
 * caught by anything but a mouse.
 */

/** One end of an edge: where its node sits, and what kind of node it is. */
export interface EdgeEndNode {
  position: Point;
  component: ComponentDefinition | undefined;
}

/** How far an orthogonal edge leaves its port before it may turn. One grid step. */
export const ORTHOGONAL_STUB = 24;

/**
 * How far above a card's top edge every top elbow sits: the stub and the crest's rise, rounded up
 * to the grid. The elbow is then on the grid for every slot, whatever the height of the port.
 */
export const TOP_ELBOW_HEIGHT = Math.ceil((ORTHOGONAL_STUB + CREST_RISE) / GRID_STEP) * GRID_STEP;

/**
 * The plain stub for an end on this side. On the bottom side it is measured from the
 * foot of the footer, so a footer that opens shortens the end and never moves the route.
 * On the top side it is measured from the top edge, so a port on the crest's rim, which stands
 * `riseUnits` above that edge, turns at the same height as a port on the edge.
 */
export const getPlainStub = (side: EdgeSide, riseUnits: number = 0): number => {
  if (side === "bottom") return ORTHOGONAL_STUB + getFooterDrop(1);
  if (side === "top") return TOP_ELBOW_HEIGHT - riseUnits;

  return ORTHOGONAL_STUB;
};

/**
 * Every edge as a polyline, whichever shape it is drawn in.
 * The sides decide the elbow: two stubs on one axis meet in a Z, two on different
 * axes meet at one corner. `resolveEdgeAttachments` chooses the sides and the turns
 * between them; this only walks what it is handed.
 */
export const buildEdgePath = (start: Point, end: Point, sides?: EdgeSides): Point[] => {
  const from = sides?.fromSide ?? "right";
  const to = sides?.toSide ?? "left";

  const leaving = buildOffsetPoint(start, from, sides?.fromStub ?? getPlainStub(from));
  const arriving = buildOffsetPoint(end, to, sides?.toStub ?? getPlainStub(to));

  /*
   * The turns come from the ROUTER when it has thought about them.
   *
   * `resolveEdgeAttachments` knows where every card is and picks a middle segment that
   * clears them; this function knows only two points and two sides. When it is
   * asked without a route — a story, a test, a span with no design behind it —
   * it falls back to the obvious turns, which are right whenever nothing is in
   * the way.
   */
  const bends = sides?.bends ?? buildPathBetween(leaving, from, arriving, to);

  return dedupe([start, leaving, ...bends, arriving, end]);
};

const OUTWARD: Record<EdgeSide, Point> = {
  top: { x: 0, y: 1 },
  bottom: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const buildOffsetPoint = (from: Point, side: EdgeSide, distance: number): Point => ({
  x: from.x + OUTWARD[side].x * distance,
  y: from.y + OUTWARD[side].y * distance,
});

/**
 * Whether two ends face each other with the target ahead of the source, so that the route
 * between them is a Z and not a wrap.
 */
export const isFacingTowardTarget = (
  from: Point,
  fromSide: EdgeSide,
  to: Point,
  toSide: EdgeSide,
): boolean => {
  const direction = OUTWARD[fromSide];
  const outwardOfTarget = OUTWARD[toSide];
  const isFacing = outwardOfTarget.x === -direction.x && outwardOfTarget.y === -direction.y;
  const gap = isTopOrBottom(fromSide)
    ? (to.y - from.y) * direction.y
    : (to.x - from.x) * direction.x;

  return isFacing && gap > 0;
};

/**
 * The shortest stub a side may have. A bottom stub is drawn from the foot of the footer, and an
 * opening footer takes the footer's drop off the stub, so a shorter one would push the port past
 * its own turn.
 */
const getStubFloor = (side: EdgeSide): number => (side === "bottom" ? getFooterDrop(1) : 0);

/**
 * The stubs of two ends that face each other, brought to meet when they would cross.
 *
 * A Z between two facing sides needs the end of the first stub to come before the end of the
 * second. When the cards are close, the stubs together are longer than the gap and the two turns
 * pass each other, so the edge doubles back. Both turns then sit at the midpoint of the two stub
 * ends. That point does not move when a footer opens, because an opening footer shortens a stub by
 * as much as it moves the port. A bottom stub keeps its floor, and the other stub takes what is
 * left. A target that lies behind its source is a wrap, not a tight gap, and keeps its stubs.
 */
export const resolveCrossedStubs = (ends: {
  from: Point;
  fromSide: EdgeSide;
  fromStub: number;
  to: Point;
  toSide: EdgeSide;
  toStub: number;
}): { from: number; to: number } => {
  const { from, fromSide, fromStub, to, toSide, toStub } = ends;
  const unchanged = { from: fromStub, to: toStub };
  if (!isFacingTowardTarget(from, fromSide, to, toSide)) return unchanged;

  const isOnVerticalAxis = isTopOrBottom(fromSide);
  const sign = isOnVerticalAxis ? OUTWARD[fromSide].y : OUTWARD[fromSide].x;
  const getAhead = (point: Point): number => (isOnVerticalAxis ? point.y : point.x) * sign;
  const fromEnd = getAhead(from) + fromStub;
  const toEnd = getAhead(to) - toStub;
  if (toEnd >= fromEnd) return unchanged;

  const earliest = getAhead(from) + getStubFloor(fromSide);
  const latest = getAhead(to) - getStubFloor(toSide);
  const middle = (fromEnd + toEnd) / 2;
  const meeting = earliest > latest ? earliest : Math.min(latest, Math.max(earliest, middle));

  return {
    from: Math.max(0, meeting - getAhead(from)),
    to: Math.max(0, getAhead(to) - meeting),
  };
};

/**
 * A stub shortened to half the room in front of its port, when a card stands in that room.
 *
 * A stub that reaches the face of a card turns on the face, and the leg that follows runs along
 * it. Half the room puts the turn in the middle of the gap. The obstacles are extents, so a stub
 * never turns under the crest of the card in front or inside its footer.
 */
export const getStubWithinFreeSpace = (
  end: { port: Point; side: EdgeSide; stub: number },
  obstacles: readonly WorldRect[],
): number => {
  const { port, side, stub } = end;
  const direction = OUTWARD[side];
  const isOnVerticalAxis = isTopOrBottom(side);
  const sign = isOnVerticalAxis ? direction.y : direction.x;
  const room = obstacles.flatMap((box) => {
    const acrossMin = isOnVerticalAxis ? box.minX : box.minY;
    const acrossMax = isOnVerticalAxis ? box.maxX : box.maxY;
    const across = isOnVerticalAxis ? port.x : port.y;
    if (across <= acrossMin || across >= acrossMax) return [];

    const nearFace =
      sign > 0 ? (isOnVerticalAxis ? box.minY : box.minX) : isOnVerticalAxis ? box.maxY : box.maxX;
    const distance = (isOnVerticalAxis ? nearFace - port.y : nearFace - port.x) * sign;

    return distance > 0 ? [distance] : [];
  });
  if (room.length === 0) return stub;

  return Math.max(getStubFloor(side), Math.min(stub, Math.min(...room) / 2));
};

export const isTopOrBottom = (side: EdgeSide): boolean => side === "top" || side === "bottom";

export const buildPathBetween = (
  from: Point,
  fromSide: EdgeSide,
  to: Point,
  toSide: EdgeSide,
): Point[] => {
  if (isTopOrBottom(fromSide) === isTopOrBottom(toSide)) {
    const isOnVerticalAxis = isTopOrBottom(fromSide);
    const middleCoordinate = isOnVerticalAxis ? (from.y + to.y) / 2 : (from.x + to.x) / 2;

    return buildZigZagPoints(from, to, isOnVerticalAxis, middleCoordinate);
  }

  return isTopOrBottom(fromSide) ? [{ x: from.x, y: to.y }] : [{ x: to.x, y: from.y }];
};

/**
 * Where a same-axis Z can put its middle segment, nearest the midpoint first.
 */
export const buildBendCandidates = (from: number, to: number): number[] => {
  const middle = (from + to) / 2;
  const length = Math.abs(to - from) || ORTHOGONAL_STUB * 4;

  return [
    middle,
    ...[0.15, 0.3, 0.42].flatMap((fraction) => [
      middle + length * fraction,
      middle - length * fraction,
    ]),
    middle + length * 0.85,
    middle - length * 0.85,
  ];
};

export const buildZigZagPoints = (
  from: Point,
  to: Point,
  vertical: boolean,
  middleCoordinate: number,
): Point[] =>
  vertical
    ? [
        { x: from.x, y: middleCoordinate },
        { x: to.x, y: middleCoordinate },
      ]
    : [
        { x: middleCoordinate, y: from.y },
        { x: middleCoordinate, y: to.y },
      ];

/**
 * Consecutive duplicates removed, because a corner that lands on its own stub
 * is a zero-length segment — and `arcTo` given two identical points draws
 * nothing at all, leaving a visible gap in the stroke.
 */
const dedupe = (points: readonly Point[]): Point[] =>
  points.filter((point, index) => {
    const previous = points[index - 1];
    return !previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 0.01;
  });

const buildArcLengths = (path: readonly Point[]): number[] =>
  path.reduce<number[]>((lengths, point, index) => {
    const previous = path[index - 1];
    if (!previous) return [0];
    const last = lengths[lengths.length - 1] ?? 0;
    return [...lengths, last + Math.hypot(point.x - previous.x, point.y - previous.y)];
  }, []);

/**
 * A point a given fraction along a path, by ARC LENGTH rather than by vertex.
 */
export const getPointAlongPath = (path: readonly Point[], fraction: number): Point => {
  const lengths = buildArcLengths(path);
  const total = lengths[lengths.length - 1] ?? 0;
  const target = total * fraction;

  const index = lengths.findIndex((length) => length >= target);
  const from = path[Math.max(0, index - 1)];
  const to = path[index];
  const before = lengths[Math.max(0, index - 1)] ?? 0;
  const after = lengths[index] ?? 0;

  if (!from || !to) return path[path.length - 1] ?? { x: 0, y: 0 };

  const segmentLength = after - before;
  const t = segmentLength > 0 ? (target - before) / segmentLength : 0;

  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
};

export const getTangentAlong = (path: readonly Point[], fraction: number): Point => {
  const pointAtFraction = getPointAlongPath(path, fraction);
  const ahead = getPointAlongPath(path, Math.min(1, fraction + 0.01));
  const behind = getPointAlongPath(path, Math.max(0, fraction - 0.01));
  const dx = ahead.x - behind.x;
  const dy = ahead.y - behind.y;
  const length = Math.hypot(dx, dy) || 1;

  return pointAtFraction === ahead ? { x: 1, y: 0 } : { x: dx / length, y: dy / length };
};

/**
 * The middle of the drawn line — where a badge ON an edge belongs.
 *
 * **The SIDES are half of what decides the shape**, so a caller holding them has
 * to pass them. Without them this walks the pre-anchor path — out of the right,
 * in through the left — which put `checkout.fan-out`'s `orders-ledger` badges 143
 * world units off their own line, further than a card is tall.
 */
export const getEdgeApexPoint = (start: Point, end: Point, sides?: EdgeSides): Point => {
  const path = buildEdgePath(start, end, sides);
  return getPointAlongPath(path, getApexFraction(path, sides));
};

/**
 * The middle of the line that the eye sees between the two cards. An end on a top side starts
 * inside the crest's rise, and an end on a bottom side inside the replica stack. On a right side
 * the stack reads as depth behind the port, so it is counted. A bottom end starts where its card
 * is drawn to, at the footer's foot when it is open (`toDrawnAttachment`).
 */
const getApexFraction = (path: readonly Point[], sides?: EdgeSides): number => {
  const total = buildArcLengths(path).at(-1) ?? 0;
  if (total === 0) return 0.5;

  const getTrim = (side: EdgeSide | undefined, stackUnits = 0): number =>
    side === "top" ? CREST_RISE : side === "bottom" ? stackUnits : 0;
  const fromTrim = getTrim(sides?.fromSide, sides?.fromStackUnits);
  const toTrim = getTrim(sides?.toSide, sides?.toStackUnits);
  return Math.min(1, (fromTrim + Math.max(0, total - fromTrim - toTrim) / 2) / total);
};

/**
 * The disc that marks a finding on an edge.
 *
 * A hair larger than a node's status badge, and for a reason rather than for
 * emphasis: this one is the ONLY thing at that spot, where a node's sits in a
 * row of up to four under a 192-unit card that already anchors the eye. It also
 * has to be hittable on a thin curve, which `EDGE_HIT_RADIUS_PX` says is the
 * hard part of pointing at an edge at all.
 */
export const EDGE_BADGE_RADIUS = 11;

/** Between two discs' edges in the row. Tight, exactly as the node band is. */
const BADGE_GAP = 3;

/**
 * Length of the arrowhead's barbs, in world units. Here rather than in the renderer because the
 * badge row has to stay clear of it.
 */
export const ARROWHEAD_SIZE = 15;

/**
 * Where the badges sit: a row starting AT the apex, running back along the curve toward the source.
 *
 * Back, because the target end is already full: the arrowhead, the port, and on a vertical
 * approach the target's own badge row. A row run forward put the async disc on the arrowhead of
 * a short edge, and the arrowhead is the one mark that can contradict the flow, so nothing may
 * cover it.
 *
 * Anchored rather than centred, which is the whole reason a row is safe here.
 * `getStatusBadgeCentre` made the same choice for the node band and gave the same
 * reason — "a node with one mark starts at the same x as a node with four" — so
 * slot 0 sits exactly where a lone disc sat before there was a row, and adding a
 * badge appends rather than shuffling. Centring would have moved the finding disc
 * sideways the moment an edge became async, and a badge that shifts when a
 * neighbour appears is a badge you cannot point at.
 */
export const getEdgeBadgeCentre = (
  start: Point,
  end: Point,
  index: number,
  sides?: EdgeSides,
): Point => {
  const apex = getEdgeApexPoint(start, end, sides);
  // Along the PATH's own direction where the row starts, not along the chord —
  // an orthogonal edge turns, and a row laid out on the chord would walk off it.
  const path = buildEdgePath(start, end, sides);
  const along = getTangentAlong(path, getApexFraction(path, sides));
  const distance = -index * (EDGE_BADGE_RADIUS * 2 + BADGE_GAP);

  return { x: apex.x + along.x * distance, y: apex.y + along.y * distance };
};

/**
 * Which side of the apex a panel about this edge should open on.
 */
export const getEdgePanelSide = (
  start: Point,
  end: Point,
  sides?: EdgeSides,
): "top" | "bottom" | "left" | "right" => {
  const path = buildEdgePath(start, end, sides);
  const along = getTangentAlong(path, 0.5);

  // Across whatever the edge is doing where the panel opens, not across the
  // chord: an orthogonal edge's middle segment is often perpendicular to the line
  // between its endpoints, and a panel placed from the chord would open into it.
  return Math.abs(along.y) > Math.abs(along.x) ? (along.y >= 0 ? "right" : "left") : "top";
};
/**
 * A badge's own box, for the hit test and for anchoring what a hover shows.
 *
 * Derived from the same point the disc is drawn at, so painter and picker
 * cannot put a badge in two places — the one-way dependency `statusBadgeBounds`
 * has on `getStatusBadgeCentre`.
 */
export const getEdgeBadgeBounds = (
  start: Point,
  end: Point,
  index: number,
  sides?: EdgeSides,
): WorldRect => {
  const centre = getEdgeBadgeCentre(start, end, index, sides);

  return {
    minX: centre.x - EDGE_BADGE_RADIUS,
    maxX: centre.x + EDGE_BADGE_RADIUS,
    minY: centre.y - EDGE_BADGE_RADIUS,
    maxY: centre.y + EDGE_BADGE_RADIUS,
  };
};

/**
 * Closest approach from a world point to the drawn curve.
 *
 * Sampled rather than solved. The exact answer is the root of a cubic, and at
 * this scale the sampled one is wrong by less than the thickness of the line it
 * is testing — which is the only tolerance that matters for a pointer.
 */
export function getDistanceToEdge(
  start: Point,
  end: Point,
  point: Point,
  sides?: EdgeSides,
): number {
  const path = buildEdgePath(start, end, sides);

  return path.reduce((nearest, vertex, index) => {
    const previous = path[index - 1];
    if (!previous) return nearest;

    return Math.min(nearest, getDistanceToSegment(previous, vertex, point));
  }, Number.POSITIVE_INFINITY);
}

const getDistanceToSegment = (from: Point, to: Point, point: Point): number => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - from.x, point.y - from.y);

  const t = Math.max(
    0,
    Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared),
  );

  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
};

/**
 * Which way a path is travelling where it passes a point, as two sides.
 *
 * World +y is UP, which is why travelling with a negative `dy` enters the top.
 */
export const getFlowThrough = (
  path: readonly Point[],
  at: Point,
): { enters: EdgeSide; leaves: EdgeSide } | undefined => {
  const nearest = path
    .slice(1)
    .reduce<{ away: number; from: Point; to: Point } | undefined>((best, to, index) => {
      const from = path[index];
      if (!from) return best;

      const line = { x: to.x - from.x, y: to.y - from.y };
      const length = line.x * line.x + line.y * line.y;
      const alongShare =
        length === 0
          ? 0
          : Math.max(
              0,
              Math.min(1, ((at.x - from.x) * line.x + (at.y - from.y) * line.y) / length),
            );
      const closest = { x: from.x + line.x * alongShare, y: from.y + line.y * alongShare };
      const away = Math.hypot(closest.x - at.x, closest.y - at.y);

      return best && best.away <= away ? best : { away, from, to };
    }, undefined);
  if (!nearest) return undefined;

  const [dx, dy] = [nearest.to.x - nearest.from.x, nearest.to.y - nearest.from.y];
  if (dx === 0 && dy === 0) return undefined;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? { enters: "left", leaves: "right" } : { enters: "right", leaves: "left" };
  }

  return dy > 0 ? { enters: "bottom", leaves: "top" } : { enters: "top", leaves: "bottom" };
};
