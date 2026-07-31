import { distanceToEdge, EDGE_HIT_DISTANCE, edgeAnchorPoint } from "./edge-geometry";
import { resolvePositions } from "./layout";
import { containsPoint, nodeBounds, portAnchors, portBounds, stepperBounds } from "./node-geometry";

import type { Point, Projector } from "./projection";
import type { ComponentDef, Scene } from "./schema";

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

export interface ScreenRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * What is under the pointer, as a union rather than an id plus a few booleans.
 *
 * A drag means something different for each of these — reposition, step a
 * count, pull a new edge — so the controls switch on it once instead of asking
 * three questions in a row and getting the order subtly wrong.
 */
export type Hit =
  | { kind: "node"; nodeId: string }
  | { kind: "replicas"; nodeId: string; delta: -1 | 1 }
  | { kind: "port"; nodeId: string; port: string; side: "in" | "out" }
  | { kind: "edge"; edgeId: string };

/**
 * Ports, then the stepper, then the body — the order they sit in on the face.
 * The pointer has to agree with the eye about what is on top.
 */
const hitWithin = (
  nodeId: string,
  position: Point,
  component: ComponentDef | undefined,
  world: Point,
): Hit | undefined => {
  const port = component
    ? portAnchors(position, component).find((anchor) => containsPoint(portBounds(anchor), world))
    : undefined;
  if (port) return { kind: "port", nodeId, port: port.key, side: port.side };

  const stepped = ([-1, 1] as const).find((delta) =>
    containsPoint(stepperBounds(position, delta), world),
  );
  if (stepped) return { kind: "replicas", nodeId, delta: stepped };

  if (containsPoint(nodeBounds(position), world)) return { kind: "node", nodeId };

  return undefined;
};

/**
 * What the pointer is over, or undefined.
 *
 * Overlaps resolve to whichever node is nearest the camera, which is also what
 * is drawn on top — picking and painting have to agree about depth or clicking
 * the visible node hits the one behind it.
 */
export function pickAt(
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
  screenPoint: Point,
): Hit | undefined {
  const world = projector.unprojectGround(screenPoint);
  if (!world) return undefined;

  const positions = resolvePositions(scene);

  const onNode = scene.nodes.reduce<{ hit: Hit; depth: number } | undefined>((nearest, node) => {
    const position = positions.get(node.id);
    if (!position) return nearest;

    const hit = hitWithin(node.id, position, components.get(node.component), world);
    if (!hit) return nearest;

    const depth = projector.depthAt(position);
    if (nearest && nearest.depth <= depth) return nearest;

    return { hit, depth };
  }, undefined)?.hit;

  // Nodes are drawn over edges, so they win the pointer over them too.
  return onNode ?? nearestEdge(scene, components, positions, world);
}

/**
 * The edge running closest to a world point, within a generous tolerance.
 *
 * Generous because an edge is a thin curve on a receding plane, and asking
 * someone to hit it exactly at the far end of the board is asking them to zoom
 * in first.
 */
const nearestEdge = (
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  positions: ReadonlyMap<string, Point>,
  world: Point,
): Hit | undefined => {
  const componentOf = (nodeId: string) => {
    const node = scene.nodes.find((each) => each.id === nodeId);
    return node ? components.get(node.component) : undefined;
  };

  const closest = scene.edges.reduce<{ edgeId: string; distance: number } | undefined>(
    (nearest, edge) => {
      const from = positions.get(edge.from.node);
      const to = positions.get(edge.to.node);
      if (!from || !to) return nearest;

      const distance = distanceToEdge(
        edgeAnchorPoint(from, componentOf(edge.from.node), "out", edge.from.port),
        edgeAnchorPoint(to, componentOf(edge.to.node), "in", edge.to.port),
        world,
      );
      if (distance > EDGE_HIT_DISTANCE) return nearest;

      return nearest && nearest.distance <= distance ? nearest : { edgeId: edge.id, distance };
    },
    undefined,
  );

  return closest ? { kind: "edge", edgeId: closest.edgeId } : undefined;
};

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
