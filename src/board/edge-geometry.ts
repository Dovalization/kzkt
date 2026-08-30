import type { EdgeSides, Side } from "./edge-anchors";
import type { Point, WorldRect } from "./projection";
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
export interface EdgeEndpoint {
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
 * precedent for deleting rather than pinning — and `edgeControlPoint`, the bow
 * it bent, went with it.
 *
 * **The old anchoring path went too.** `edgeAnchorPoint` and `edgeAnchors` put
 * every `in` on a card's left edge and every `out` on its right;
 * `resolveEdgeAnchors` has chosen sides from where the other node sits since
 * Phase 45, so both were dead in `src` and reachable only from a test — which
 * was therefore pinning a shape the board does not draw. `docs/MILESTONE-45.md`
 */

/** How far an orthogonal edge leaves its port before it may turn. One grid step. */
export const ORTHOGONAL_STUB = 24;

/**
 * Every edge as a polyline, whichever shape it is drawn in.
 *
 * **One representation, four readers.** The stroke, the flow dashes, the apex
 * and the hit test all used to derive the curve separately — `flow-dashes.ts`
 * carried its own private copy of `quadraticAt` — and a polyline is what three
 * of the four were already reducing it to. It is also the shape a ROUTE has, so
 * waypoints later insert points here rather than needing a fifth derivation.
 *
 * Ports decide the elbow: `portAnchors` puts every `in` on a card's left edge
 * and every `out` on its right, so a forward edge is a Z — out, across, in —
 * and only a backward one needs to go around.
 */
export const edgePath = (start: Point, end: Point, sides?: EdgeSides): Point[] => {
  // Absent sides is the pre-anchor shape: out of the right, in through the left.
  const from = sides?.fromSide ?? "right";
  const to = sides?.toSide ?? "left";

  const leaving = step(start, from, ORTHOGONAL_STUB);
  const arriving = step(end, to, ORTHOGONAL_STUB);

  /*
   * The turns come from the ROUTER when it has thought about them.
   *
   * `resolveEdgeAnchors` knows where every card is and picks a middle run that
   * clears them; this function knows only two points and two sides. When it is
   * asked without a route — a story, a test, a span with no design behind it —
   * it falls back to the obvious turns, which are right whenever nothing is in
   * the way.
   */
  const turns = sides?.via ?? between(leaving, from, arriving, to);

  return dedupe([start, leaving, ...turns, arriving, end]);
};

/** Which way a side points out of its card. */
const OUTWARD: Record<Side, Point> = {
  top: { x: 0, y: 1 },
  bottom: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const step = (from: Point, side: Side, distance: number): Point => ({
  x: from.x + OUTWARD[side].x * distance,
  y: from.y + OUTWARD[side].y * distance,
});

export const isVertical = (side: Side): boolean => side === "top" || side === "bottom";

/**
 * The turns between two stubs, given the axis each one is travelling on.
 *
 * Three cases, and they are the whole of orthogonal routing without obstacles.
 * Two stubs on the SAME axis meet at a midpoint on that axis — a Z. Two on
 * DIFFERENT axes need exactly one corner, and which corner is decided by which
 * stub owns which coordinate. Anything else is the obstacle problem, which this
 * does not try to solve: `docs/MILESTONE-45.md` keeps lane assignment and
 * card avoidance as later steps with their own triggers.
 */
export const between = (from: Point, fromSide: Side, to: Point, toSide: Side): Point[] => {
  if (isVertical(fromSide) === isVertical(toSide)) {
    const isOnVerticalAxis = isVertical(fromSide);
    const at = isOnVerticalAxis ? (from.y + to.y) / 2 : (from.x + to.x) / 2;

    return zigZag(from, to, isOnVerticalAxis, at);
  }

  // The vertical stub keeps its x and the horizontal one keeps its y, so the
  // single corner is the point where those two lines meet.
  return isVertical(fromSide) ? [{ x: from.x, y: to.y }] : [{ x: to.x, y: from.y }];
};

/**
 * Where a same-axis Z can put its middle run, nearest the midpoint first.
 *
 * The midpoint is the shape everyone expects, so it is tried first and wins
 * whenever it is clear. The rest fan outward in both directions, and the last
 * few sit BEYOND the two stubs — a detour rather than a Z, which is the only
 * thing left when the whole span between them is occupied.
 */
export const turnCandidates = (from: number, to: number): number[] => {
  const middle = (from + to) / 2;
  const span = Math.abs(to - from) || ORTHOGONAL_STUB * 4;

  return [
    middle,
    ...[0.15, 0.3, 0.42].flatMap((fraction) => [
      middle + span * fraction,
      middle - span * fraction,
    ]),
    middle + span * 0.85,
    middle - span * 0.85,
  ];
};

/** The two turns of a Z, given which coordinate its middle run sits on. */
export const zigZag = (from: Point, to: Point, vertical: boolean, at: number): Point[] =>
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
const arcLengths = (path: readonly Point[]): number[] =>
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
 * units and the run across can be 400 — so the halfway vertex is nowhere near
 * the halfway point, and the marks would bunch at whichever corner happened to
 * be in the middle of the list.
 */
export const pointAlongPath = (path: readonly Point[], fraction: number): Point => {
  const lengths = arcLengths(path);
  const total = lengths[lengths.length - 1] ?? 0;
  const target = total * fraction;

  const index = lengths.findIndex((length) => length >= target);
  const from = path[Math.max(0, index - 1)];
  const to = path[index];
  const before = lengths[Math.max(0, index - 1)] ?? 0;
  const after = lengths[index] ?? 0;

  if (!from || !to) return path[path.length - 1] ?? { x: 0, y: 0 };

  const span = after - before;
  const t = span > 0 ? (target - before) / span : 0;

  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
};

/** The unit direction of the segment a fraction along the path sits on. */
export const tangentAlongPath = (path: readonly Point[], fraction: number): Point => {
  const at = pointAlongPath(path, fraction);
  const ahead = pointAlongPath(path, Math.min(1, fraction + 0.01));
  const behind = pointAlongPath(path, Math.max(0, fraction - 0.01));
  const dx = ahead.x - behind.x;
  const dy = ahead.y - behind.y;
  const span = Math.hypot(dx, dy) || 1;

  return at === ahead ? { x: 1, y: 0 } : { x: dx / span, y: dy / span };
};

/**
 * The middle of the drawn line — where a mark ON an edge belongs.
 *
 * **Arc length, not the halfway vertex.** An elbow's segments differ by an order
 * of magnitude — a stub is 24 units and the run across can be 400 — so the
 * middle VERTEX is nowhere near the middle of the line, and a row of marks
 * anchored there would bunch at whichever corner happened to be in the middle
 * of the list.
 *
 * **The SIDES are half of what decides the shape**, so a caller holding them has
 * to pass them. Without them this walks the pre-anchor path — out of the right,
 * in through the left — which put `checkout.fan-out`'s `orders-ledger` marks 143
 * world units off their own line, further than a card is tall.
 *
 * A bow was the other case until Phase 45, and its apex was PARAMETRIC rather
 * than arc-length — `quadraticAt` at t = 0.5, which differs by five to eleven
 * world units on an asymmetric span. Both arms went with `EDGE_STYLE`.
 */
export const edgeApexPoint = (start: Point, end: Point, sides?: EdgeSides): Point =>
  pointAlongPath(edgePath(start, end, sides), 0.5);

/**
 * The disc that marks a finding on an edge.
 *
 * A hair larger than a node's status badge, and for a reason rather than for
 * emphasis: this one is the ONLY thing at that spot, where a node's sits in a
 * row of up to four under a 192-unit card that already anchors the eye. It also
 * has to be hittable on a thin curve, which `EDGE_HIT_DISTANCE` says is the
 * hard part of pointing at an edge at all.
 */
export const EDGE_BADGE_RADIUS = 11;

/** Between two discs' edges in the row. Tight, exactly as the node band is. */
const MARK_SPACING = 3;

/**
 * Where the marks sit: a row starting AT the apex, running along the curve.
 *
 * Anchored rather than centred, which is the whole reason a row is safe here.
 * `statusBadgeCentre` made the same choice for the node band and gave the same
 * reason — "a node with one mark starts at the same x as a node with four" — so
 * slot 0 sits exactly where a lone disc sat before there was a row, and adding a
 * mark appends rather than shuffling. Centring would have moved the finding disc
 * sideways the moment an edge became async, and a mark that shifts when a
 * neighbour appears is a mark you cannot point at.
 *
 * Along the CHORD direction, which is the curve's own tangent at the apex — that
 * is a property of a quadratic whose control point sits above the chord midpoint,
 * so the row lies on the line rather than drifting off a steep edge the way a
 * horizontal row would.
 */
export const edgeMarkCentre = (
  start: Point,
  end: Point,
  index: number,
  sides?: EdgeSides,
): Point => {
  const apex = edgeApexPoint(start, end, sides);
  // Along the PATH's own direction where the row starts, not along the chord —
  // an orthogonal edge turns, and a row laid out on the chord would walk off it.
  // For a bow the two agree: a quadratic's tangent at its apex is parallel to
  // the chord, which is why the row looked right before there was a path at all.
  const along = tangentAlongPath(edgePath(start, end, sides), 0.5);
  const distance = index * (EDGE_BADGE_RADIUS * 2 + MARK_SPACING);

  return { x: apex.x + along.x * distance, y: apex.y + along.y * distance };
};

/**
 * How far off the line an edge's own name sits, in world units.
 *
 * Clear of the mark row rather than sharing it. A disc is `EDGE_BADGE_RADIUS`
 * about the apex and the label is roughly as tall again, so anything under
 * about twice the radius puts a name through a finding — and the marks cannot
 * move for it, since slot 0 sitting exactly at the apex is what keeps a lone
 * disc where a lone disc has always been.
 */
const LABEL_OFFSET = EDGE_BADGE_RADIUS * 2;

/**
 * Where an edge's own name goes: beside the apex, across the line.
 *
 * **Beside rather than on**, which is the whole of the placement decision. The
 * finding TITLE was tried at the apex itself and measured out — 185 world units
 * of sentence between two cards 188 apart — and a name is shorter but shares
 * the point with whatever discs the edge is carrying. Offsetting across the
 * line costs nothing and collides with nothing: the marks stay on the path, the
 * name sits beside it, and neither has to know about the other.
 *
 * The side is whichever normal points UP on screen, falling back to the right
 * where the line is horizontal — a rule rather than a preference, so a name does
 * not hop across its own edge when a node moves a few units.
 */
export const edgeLabelAnchor = (start: Point, end: Point, sides?: EdgeSides): Point => {
  const apex = edgeApexPoint(start, end, sides);
  const along = tangentAlongPath(edgePath(start, end, sides), 0.5);
  const normal = { x: -along.y, y: along.x };
  const isUpward = normal.y > 0 || (normal.y === 0 && normal.x > 0);
  const across = isUpward ? normal : { x: -normal.x, y: -normal.y };

  return { x: apex.x + across.x * LABEL_OFFSET, y: apex.y + across.y * LABEL_OFFSET };
};

/**
 * Which side of the apex a panel about this edge should open on.
 *
 * Across the chord, away from the bow: the two nodes an edge connects sit at
 * its ENDS, so the axis ALONG the chord is exactly where the cards are. A fixed
 * `side="top"` was fine while the panel was two rows and buried a whole card
 * once it grew to seven.
 */
export const edgePanelSide = (
  start: Point,
  end: Point,
  sides?: EdgeSides,
): "top" | "bottom" | "left" | "right" => {
  const path = edgePath(start, end, sides);
  const along = tangentAlongPath(path, 0.5);

  // Across whatever the edge is doing where the panel opens, not across the
  // chord: an orthogonal edge's middle run is often perpendicular to the line
  // between its endpoints, and a panel placed from the chord would open into it.
  return Math.abs(along.y) > Math.abs(along.x) ? (along.y >= 0 ? "right" : "left") : "top";
};
/**
 * A mark's own box, for the hit test and for anchoring what a hover shows.
 *
 * Derived from the same point the disc is drawn at, so painter and picker
 * cannot put a mark in two places — the one-way dependency `statusBadgeBounds`
 * has on `statusBadgeCentre`.
 */
export const edgeMarkBounds = (
  start: Point,
  end: Point,
  index: number,
  sides?: EdgeSides,
): WorldRect => {
  const centre = edgeMarkCentre(start, end, index, sides);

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
export function distanceToEdge(start: Point, end: Point, point: Point, sides?: EdgeSides): number {
  const path = edgePath(start, end, sides);

  return path.reduce((nearest, vertex, index) => {
    const previous = path[index - 1];
    if (!previous) return nearest;

    return Math.min(nearest, distanceToSegment(previous, vertex, point));
  }, Number.POSITIVE_INFINITY);
}

/** Perpendicular distance to a segment, clamped to its ends. */
const distanceToSegment = (from: Point, to: Point, point: Point): number => {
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

/** How close the pointer has to be, in world units. Generous — edges are thin. */
export const EDGE_HIT_DISTANCE = 26;
