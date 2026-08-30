import { portAnchors } from "./port-geometry";

import type { EdgeSides, Side } from "./edge-anchors";
import type { Point, WorldRect } from "./projection";
import type { Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Where an edge runs, on the ground.
 *
 * Shared by the renderer and the hit test for the same reason node geometry is:
 * a curve you can see and a curve you can click have to be the same curve, and
 * two modules each deriving it would drift by a few world units and never be
 * caught by anything but a mouse.
 */

/**
 * Where an edge leaves or arrives.
 *
 * The declared port when the edge names one, that side's first port otherwise,
 * and the node's centre as a last resort. An edge with no port is still a real
 * edge — `carries` and `fanout` are what the solver reads — so it has to draw
 * somewhere rather than vanish.
 */
export function edgeAnchorPoint(
  position: Point,
  component: ComponentDefinition | undefined,
  side: "in" | "out",
  portKey: string | undefined,
): Point {
  if (!component) return position;

  const anchors = portAnchors(position, component).filter((anchor) => anchor.side === side);
  const named = portKey ? anchors.find((anchor) => anchor.key === portKey) : undefined;

  return (named ?? anchors[0])?.point ?? position;
}

/** One end of an edge: where its node sits, and what kind of node it is. */
export interface EdgeEndpoint {
  position: Point;
  component: ComponentDefinition | undefined;
}

/**
 * Both ends of an edge, anchored — or nothing if either end is unresolvable.
 *
 * Takes a lookup rather than a map because a missing node means different
 * things on either side of the renderer boundary, and neither caller can be
 * given the other's answer. The renderer looks through its renderable set, which
 * excludes nodes behind the camera: an edge to an off-screen node correctly
 * draws nothing. The hit test looks through the design, which is total: a miss
 * there is a stale reference to a deleted node. Both want "give up", so the
 * shared part is what happens AFTER the lookup — and only the caller can say
 * what a lookup even means.
 */
export function edgeAnchors(
  edge: Pick<Edge, "from" | "to">,
  lookup: (nodeId: string) => EdgeEndpoint | undefined,
): [Point, Point] | undefined {
  const fromEndpoint = lookup(edge.from.node);
  const toEndpoint = lookup(edge.to.node);
  if (!fromEndpoint || !toEndpoint) return undefined;

  return [
    edgeAnchorPoint(fromEndpoint.position, fromEndpoint.component, "out", edge.from.port),
    edgeAnchorPoint(toEndpoint.position, toEndpoint.component, "in", edge.to.port),
  ];
}

/**
 * The control point of the quadratic the edge is drawn as.
 *
 * Bowed toward the viewer — world y decreases toward the camera. A straight
 * line between two nodes on a plane reads correctly as a line on the plane, and
 * then two edges between the same pair sit exactly on top of each other. The
 * bow separates them and gives the arrowhead an unambiguous direction.
 */
export const edgeControlPoint = (start: Point, end: Point): Point => ({
  x: (start.x + end.x) / 2,
  y: (start.y + end.y) / 2 - Math.abs(end.x - start.x) * 0.12 - 24,
});

/**
 * Which shape an edge is drawn as, for as long as this is an experiment.
 *
 * A module constant rather than a document field or a preference, deliberately:
 * the question being asked is whether the board READS better as wiring than as
 * flow, and that is answered by looking at it, not by shipping a setting nobody
 * has a reason to change yet. If orthogonal wins it becomes the only style and
 * this goes; if it loses the whole branch does.
 */
export type EdgeStyle = "bezier" | "orthogonal";
export const EDGE_STYLE = "orthogonal" as EdgeStyle;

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
  if (EDGE_STYLE === "bezier") {
    const control = edgeControlPoint(start, end);
    return Array.from({ length: CURVE_SAMPLES + 1 }, (_, index) =>
      quadraticAt(start, control, end, index / CURVE_SAMPLES),
    );
  }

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

const quadraticAt = (start: Point, control: Point, end: Point, t: number): Point => {
  const inverse = 1 - t;
  return {
    x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
    y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
  };
};

/**
 * The middle of the drawn curve — where a mark ON an edge belongs.
 *
 * NOT `edgeControlPoint`, which is the tempting one and is wrong: a quadratic's
 * control point does not lie on its curve. It sits a full bow off the chord
 * where the curve reaches only half of one, so a disc placed there would float
 * clear of its own edge by `bow / 2` — twelve world units on a short edge and
 * forty-eight on a wide one, since the bow grows with the span.
 *
 * `quadraticAt` at the halfway point rather than the closed form that falls out
 * of it. The closed form is two lines and it would be a SECOND derivation of the
 * same curve, which is exactly what this module exists to prevent.
 */
export const edgeApexPoint = (start: Point, end: Point, sides?: EdgeSides): Point =>
  /*
   * Two shapes, two meanings of "the middle", and they are not the same point.
   *
   * A bow's midpoint is PARAMETRIC — `quadraticAt` at t = 0.5 — which is where
   * it has always been and what every mark on the board is placed relative to.
   * Taking the arc-length midpoint instead moves it by five to eleven world
   * units on an asymmetric span, which is most of a mark disc.
   *
   * An elbow has no parameter to take the middle of, and its segments differ by
   * an order of magnitude — a stub is 24 units and the run across can be 400 —
   * so the halfway VERTEX is nowhere near the halfway point and a row of marks
   * anchored there would bunch at whichever corner happened to be in the middle
   * of the list. Arc length is the only thing that reads as the middle.
   */
  EDGE_STYLE === "bezier"
    ? quadraticAt(start, edgeControlPoint(start, end), end, 0.5)
    : pointAlongPath(edgePath(start, end, sides), 0.5);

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

/** Enough to be within a few world units of the true curve at any zoom. */
const CURVE_SAMPLES = 24;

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
