import { portAnchors } from "./port-geometry";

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
export const edgeApexPoint = (start: Point, end: Point): Point =>
  quadraticAt(start, edgeControlPoint(start, end), end, 0.5);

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
export const edgeMarkCentre = (start: Point, end: Point, index: number): Point => {
  const apex = edgeApexPoint(start, end);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  // A zero-length chord is a self-edge drawn as a point; stack the row on it
  // rather than dividing by zero.
  const span = Math.hypot(dx, dy) || 1;
  const along = index * (EDGE_BADGE_RADIUS * 2 + MARK_SPACING);

  return { x: apex.x + (dx / span) * along, y: apex.y + (dy / span) * along };
};

/**
 * Which side of the apex a panel about this edge should open on.
 *
 * Across the chord, away from the bow: the two nodes an edge connects sit at
 * its ENDS, so the axis ALONG the chord is exactly where the cards are. A fixed
 * `side="top"` was fine while the panel was two rows and buried a whole card
 * once it grew to seven.
 */
export const edgePanelSide = (start: Point, end: Point): "top" | "bottom" | "left" | "right" => {
  const apex = edgeApexPoint(start, end);
  const control = edgeControlPoint(start, end);
  const away = { x: apex.x - control.x, y: apex.y - control.y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  // A steep edge puts its cards above and below, so the panel goes beside it.
  if (Math.abs(dy) > Math.abs(dx)) return away.x >= 0 ? "right" : "left";

  // World y grows toward the top of the screen, so away-from-bow is `top`.
  return away.y >= 0 ? "top" : "bottom";
};

/**
 * A mark's own box, for the hit test and for anchoring what a hover shows.
 *
 * Derived from the same point the disc is drawn at, so painter and picker
 * cannot put a mark in two places — the one-way dependency `statusBadgeBounds`
 * has on `statusBadgeCentre`.
 */
export const edgeMarkBounds = (start: Point, end: Point, index: number): WorldRect => {
  const centre = edgeMarkCentre(start, end, index);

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
export function distanceToEdge(start: Point, end: Point, point: Point): number {
  const control = edgeControlPoint(start, end);

  return Array.from({ length: CURVE_SAMPLES + 1 }, (_, index) => index / CURVE_SAMPLES).reduce(
    (nearest, t) => {
      const on = quadraticAt(start, control, end, t);
      return Math.min(nearest, Math.hypot(on.x - point.x, on.y - point.y));
    },
    Number.POSITIVE_INFINITY,
  );
}

/** How close the pointer has to be, in world units. Generous — edges are thin. */
export const EDGE_HIT_DISTANCE = 26;
