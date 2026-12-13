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

/**
 * ~~Which shape an edge is drawn as~~ — orthogonal, and the switch is gone.
 *
 * `EDGE_STYLE` sat here as `"bezier" | "orthogonal"` while the question was
 * open, its own docstring promising that "if orthogonal wins it becomes the only
 * style and this goes". It won at Phase 45 and outlived the question by a phase.
 * A field nobody can change is state that misleads — the pitched camera's
 * precedent for deleting rather than fixing — and `edgeControlPoint`, the bow
 * it bent, went with it.
 *
 * **The old anchoring path went too.** `edgeAnchorPoint` and `edgeAnchors` put
 * every `in` on a card's left edge and every `out` on its right;
 * `resolveEdgeAttachments` has chosen sides from where the other node sits since
 * Phase 45, so both were dead in `src` and reachable only from a test — which
 * was therefore fixing a shape the board does not draw. Phase 45
 */

/** How far an orthogonal edge leaves its port before it may turn. One grid step. */
export const ORTHOGONAL_STUB = 24;

/**
 * The plain stub for an end on this side. On the bottom side it is measured from the
 * foot of the footer, so a footer that opens shortens the end and never moves the route.
 */
export const getPlainStub = (side: EdgeSide): number =>
  side === "bottom" ? ORTHOGONAL_STUB + getFooterDrop(1) : ORTHOGONAL_STUB;

/**
 * Every edge as a polyline, whichever shape it is drawn in.
 *
 * **One representation, four readers.** The stroke, the flow dashes, the apex
 * and the hit test all used to derive the curve separately — `flow-dashes.ts`
 * carried its own private copy of `quadraticAt` — and a polyline is what three
 * of the four were already reducing it to. It is also the shape a ROUTE has, so
 * waypoints later insert points here rather than needing a fifth derivation.
 *
 * The sides decide the elbow: two stubs on one axis meet in a Z, two on different
 * axes meet at one corner. `resolveEdgeAttachments` chooses the sides and the turns
 * between them; this only walks what it is handed.
 */
export const buildEdgePath = (start: Point, end: Point, sides?: EdgeSides): Point[] => {
  // Absent sides is the pre-anchor shape: out of the right, in through the left.
  const from = sides?.fromSide ?? "right";
  const to = sides?.toSide ?? "left";

  // The standoff is per END, because a fan of edges on one side nests rather
  // than stacking every turn on one line — see `EdgeSides.fromStub`.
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

/** Which way a side points out of its card. */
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

export const isTopOrBottom = (side: EdgeSide): boolean => side === "top" || side === "bottom";

/**
 * The turns between two stubs, given the axis each one is travelling on.
 *
 * Three cases, and they are the whole of orthogonal routing without obstacles.
 * Two stubs on the SAME axis meet at a midpoint on that axis — a Z. Two on
 * DIFFERENT axes need exactly one corner, and which corner is decided by which
 * stub owns which coordinate. Anything else is the obstacle problem, which this
 * does not try to solve: Phase 45 keeps lane assignment and
 * card avoidance as later steps with their own triggers.
 */
export const buildPathBetween = (
  from: Point,
  fromSide: EdgeSide,
  to: Point,
  toSide: EdgeSide,
): Point[] => {
  if (isTopOrBottom(fromSide) === isTopOrBottom(toSide)) {
    const isOnVerticalAxis = isTopOrBottom(fromSide);
    const at = isOnVerticalAxis ? (from.y + to.y) / 2 : (from.x + to.x) / 2;

    return buildZigZagPoints(from, to, isOnVerticalAxis, at);
  }

  // The vertical stub keeps its x and the horizontal one keeps its y, so the
  // single corner is the point where those two lines meet.
  return isTopOrBottom(fromSide) ? [{ x: from.x, y: to.y }] : [{ x: to.x, y: from.y }];
};

/**
 * Where a same-axis Z can put its middle segment, nearest the midpoint first.
 *
 * The midpoint is the shape everyone expects, so it is tried first and wins
 * whenever it is clear. The rest fan outward in both directions, and the last
 * few sit BEYOND the two stubs — a detour rather than a Z, which is the only
 * thing left when the whole span between them is occupied.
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

/** The two turns of a Z, given which coordinate its middle segment sits on. */
export const buildZigZagPoints = (
  from: Point,
  to: Point,
  vertical: boolean,
  at: number,
): Point[] =>
  vertical
    ? [
        { x: from.x, y: at },
        { x: to.x, y: at },
      ]
    : [
        { x: at, y: from.y },
        { x: at, y: to.y },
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

/** Cumulative arc length at each vertex, so a fraction can be resolved to a point. */
const buildArcLengths = (path: readonly Point[]): number[] =>
  path.reduce<number[]>((lengths, point, index) => {
    const previous = path[index - 1];
    if (!previous) return [0];
    const last = lengths[lengths.length - 1] ?? 0;
    return [...lengths, last + Math.hypot(point.x - previous.x, point.y - previous.y)];
  }, []);

/**
 * A point a given fraction along a path, by ARC LENGTH rather than by vertex.
 *
 * By length because an orthogonal path's segments differ wildly — a stub is 24
 * units and the segment across can be 400 — so the halfway vertex is nowhere near
 * the halfway point, and the badges would bunch at whichever corner happened to
 * be in the middle of the list.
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

/** The unit direction of the segment a fraction along the path sits on. */
export const getTangentAlong = (path: readonly Point[], fraction: number): Point => {
  const at = getPointAlongPath(path, fraction);
  const ahead = getPointAlongPath(path, Math.min(1, fraction + 0.01));
  const behind = getPointAlongPath(path, Math.max(0, fraction - 0.01));
  const dx = ahead.x - behind.x;
  const dy = ahead.y - behind.y;
  const length = Math.hypot(dx, dy) || 1;

  return at === ahead ? { x: 1, y: 0 } : { x: dx / length, y: dy / length };
};

/**
 * The middle of the drawn line — where a badge ON an edge belongs.
 *
 * **Arc length, not the halfway vertex.** An elbow's segments differ by an order
 * of magnitude — a stub is 24 units and the segment across can be 400 — so the
 * middle VERTEX is nowhere near the middle of the line, and a row of badges
 * anchored there would bunch at whichever corner happened to be in the middle
 * of the list.
 *
 * **The SIDES are half of what decides the shape**, so a caller holding them has
 * to pass them. Without them this walks the pre-anchor path — out of the right,
 * in through the left — which put `checkout.fan-out`'s `orders-ledger` badges 143
 * world units off their own line, further than a card is tall.
 *
 * A bow was the other case until Phase 45, and its apex was PARAMETRIC rather
 * than arc-length — `quadraticAt` at t = 0.5, which differs by five to eleven
 * world units on an asymmetric span. Both arms went with `EDGE_STYLE`.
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
 *
 * Was 9, chosen when the head was drawn under the port disc and so never seen
 * at any zoom. Against a 192-unit card it read as a tick rather than as an
 * arrow the moment it became visible.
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
 *
 * Along the CHORD direction, which is the curve's own tangent at the apex — that
 * is a property of a quadratic whose control point sits above the chord midpoint,
 * so the row lies on the line rather than drifting off a steep edge the way a
 * horizontal row would.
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
  // For a bow the two agree: a quadratic's tangent at its apex is parallel to
  // the chord, which is why the row looked right before there was a path at all.
  const path = buildEdgePath(start, end, sides);
  const along = getTangentAlong(path, getApexFraction(path, sides));
  const distance = -index * (EDGE_BADGE_RADIUS * 2 + BADGE_GAP);

  return { x: apex.x + along.x * distance, y: apex.y + along.y * distance };
};

/**
 * Which side of the apex a panel about this edge should open on.
 *
 * Across the chord, away from the bow: the two nodes an edge connects sit at
 * its ENDS, so the axis ALONG the chord is exactly where the cards are. A fixed
 * `side="top"` was fine while the panel was two rows and buried a whole card
 * once it grew to seven.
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

/** Perpendicular distance to a segment, clamped to its ends. */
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
 * **For a node dropped ON an edge.** The user put it on the wire, so the wire
 * should go on flowing the way it already was: a line running downward through
 * the drop point should arrive at the new card's TOP and leave from its BOTTOM.
 * Without this the router re-picks both sides from where the neighbours now
 * sit, and a node spliced into a vertical segment comes out entered from the left
 * and left from the right — correct by its own lights and nothing like the
 * gesture that asked for it.
 *
 * The nearest segment decides, measured to the segment rather than to its ends,
 * so a drop anywhere along a long segment gives that segment's direction rather than
 * whichever corner happened to be closer.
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
