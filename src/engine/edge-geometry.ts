import { portAnchors } from "./node-geometry";

import type { Point } from "./projection";
import type { ComponentDef } from "./schema";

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
  component: ComponentDef | undefined,
  side: "in" | "out",
  portKey: string | undefined,
  /**
   * The node's card scale. An open card is a quarter larger, so its ports have
   * moved out with its edges — and an edge that ignored this would stop short of
   * the card it connects to, which is the one artefact a scaling card can produce.
   */
  scale = 1,
): Point {
  if (!component) return position;

  const anchors = portAnchors(position, component, scale).filter((anchor) => anchor.side === side);
  const named = portKey ? anchors.find((anchor) => anchor.key === portKey) : undefined;

  return (named ?? anchors[0])?.point ?? position;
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
