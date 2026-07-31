import { resolvePositions } from "./layout";

import type { Point, Projector } from "./projection";
import type { Scene } from "./schema";

/**
 * Hit-testing, in world space.
 *
 * One unprojection, then geometry on the ground plane — never N projections
 * compared in screen space. Both give the same answer for a point, so the
 * reason is not correctness but where the cost sits: unprojecting is O(1) in
 * the number of nodes and projecting is O(N), and screen-space comparison
 * quietly reintroduces the perspective into every test that was supposed to be
 * about the board.
 */

/** Footprint on the ground, in world units. Roughly 3.5 × 2 minor grid cells. */
export const NODE_FOOTPRINT = { width: 168, height: 96 };

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ScreenRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const nodeBounds = (position: Point): WorldRect => ({
  minX: position.x - NODE_FOOTPRINT.width / 2,
  maxX: position.x + NODE_FOOTPRINT.width / 2,
  minY: position.y - NODE_FOOTPRINT.height / 2,
  maxY: position.y + NODE_FOOTPRINT.height / 2,
});

const containsPoint = (rect: WorldRect, point: Point): boolean =>
  point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY;

/**
 * The node under a screen point, or undefined.
 *
 * Overlaps resolve to whichever is nearest the camera, which is also what is
 * drawn on top — picking and painting have to agree about depth or clicking
 * the visible node selects the one behind it.
 */
export function pickNodeAt(
  scene: Scene,
  projector: Projector,
  screenPoint: Point,
): string | undefined {
  const world = projector.unprojectGround(screenPoint);
  if (!world) return undefined;

  const positions = resolvePositions(scene);

  return scene.nodes.reduce<{ id: string; depth: number } | undefined>((nearest, node) => {
    const position = positions.get(node.id);
    if (!position || !containsPoint(nodeBounds(position), world)) return nearest;

    const depth = projector.depthAt(position);
    if (nearest && nearest.depth <= depth) return nearest;

    return { id: node.id, depth };
  }, undefined)?.id;
}

/** Just below the vanishing line, where unprojection is defined but enormous. */
const HORIZON_MARGIN = 1;

/**
 * The four ground points a screen rectangle covers — a trapezoid, not a
 * rectangle, which is the whole reason this is done in world space.
 *
 * A marquee dragged off the top of the screen reaches above the vanishing
 * line, where no ground point exists. Clamping to just below the horizon keeps
 * the gesture working instead of silently selecting nothing, at the cost of a
 * very deep far edge — which is what the user asked for by dragging there.
 */
const groundQuad = (projector: Projector, rect: ScreenRect): Point[] => {
  const belowHorizon = (y: number) => Math.max(y, projector.horizonY + HORIZON_MARGIN);

  const corners: Point[] = [
    { x: rect.minX, y: belowHorizon(rect.minY) },
    { x: rect.maxX, y: belowHorizon(rect.minY) },
    { x: rect.maxX, y: belowHorizon(rect.maxY) },
    { x: rect.minX, y: belowHorizon(rect.maxY) },
  ];

  return corners
    .map((corner) => projector.unprojectGround(corner))
    .filter((point): point is Point => point !== null);
};

/**
 * Winding-agnostic point-in-convex-polygon. The ground quad's orientation
 * flips with pitch and yaw, so testing for one sign would select correctly
 * from one camera and select nothing from another.
 */
const insideConvex = (polygon: readonly Point[], point: Point): boolean => {
  const crosses = polygon.map((corner, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? corner;
    return (next.x - corner.x) * (point.y - corner.y) - (next.y - corner.y) * (point.x - corner.x);
  });

  return crosses.every((cross) => cross >= 0) || crosses.every((cross) => cross <= 0);
};

/**
 * Nodes whose centre falls inside a marquee.
 *
 * Centre-in-quad rather than footprint-intersects-quad: predictable, easy to
 * explain, and one rule rather than four edge cases. The cost is that grazing
 * a node's edge does not select it — worth revisiting once there is something
 * on the board to have an opinion about.
 */
export function nodesInScreenRect(scene: Scene, projector: Projector, rect: ScreenRect): string[] {
  const quad = groundQuad(projector, rect);
  if (quad.length !== 4) return [];

  const positions = resolvePositions(scene);

  return scene.nodes
    .filter((node) => {
      const position = positions.get(node.id);
      return position !== undefined && insideConvex(quad, position);
    })
    .map((node) => node.id);
}

export const screenRectFrom = (from: Point, to: Point): ScreenRect => ({
  minX: Math.min(from.x, to.x),
  maxX: Math.max(from.x, to.x),
  minY: Math.min(from.y, to.y),
  maxY: Math.max(from.y, to.y),
});
