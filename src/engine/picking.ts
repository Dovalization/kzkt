import { distanceToEdge, EDGE_HIT_DISTANCE, edgeAnchorPoint } from "./edge-geometry";
import { placedNodes, resolvePositions } from "./layout";
import {
  cardScale,
  containsPoint,
  controlBounds,
  nodeHitBounds,
  stepperLayout,
} from "./node-geometry";
import { portAnchors, portBounds } from "./port-geometry";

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
 * A drag means something different for each of these — reposition, pull a new
 * edge, select — so the controls switch on it once instead of asking questions
 * in a row and getting the order subtly wrong.
 *
 * `toggle` is the chevron, and only the chevron. Clicking anywhere on the card
 * was tried and reverted: a press on a card is the start of a drag until it is
 * not, so the toggle had to resolve on pointer UP, which meant every nudge that
 * fell short of the move threshold flipped a card open.
 *
 * `replicas` steps the count and no longer depends on a card being open, because
 * the plates are on the row permanently. That is the whole reason they moved
 * there: scaling a service is one click again rather than two.
 */
export type Hit =
  | { kind: "node"; nodeId: string }
  | { kind: "toggle"; nodeId: string }
  | { kind: "replicas"; nodeId: string; delta: -1 | 1 }
  | { kind: "port"; nodeId: string; port: string; side: "in" | "out" }
  | { kind: "edge"; edgeId: string };

/**
 * Ports, then the body — the order they sit in on the face. The pointer has to
 * agree with the eye about what is on top.
 */
const hitWithin = (
  nodeId: string,
  position: Point,
  component: ComponentDef | undefined,
  world: Point,
  isOpen: boolean,
): Hit | undefined => {
  // The TARGET scale, matching `cardBounds` — for the ~200ms of a growth the hit
  // areas are where the card is going rather than where it is.
  const scale = cardScale(isOpen ? 1 : 0);

  const port = component
    ? portAnchors(position, component, scale).find((anchor) =>
        containsPoint(portBounds(anchor, scale), world),
      )
    : undefined;
  if (port) return { kind: "port", nodeId, port: port.key, side: port.side };

  if (containsPoint(controlBounds(position, scale), world)) return { kind: "toggle", nodeId };

  // The stepper is on the row now, permanently, so this no longer depends on the
  // card being open — which is the whole point of moving it there.
  const stepper = stepperLayout(position, scale);
  if (containsPoint(stepper.minus, world)) return { kind: "replicas", nodeId, delta: -1 };
  if (containsPoint(stepper.plus, world)) return { kind: "replicas", nodeId, delta: 1 };

  // The label counts as the node, so clicking a name selects it. Body included,
  // so an open card drags from anywhere on it.
  if (containsPoint(nodeHitBounds(position, isOpen ? 1 : 0), world)) {
    return { kind: "node", nodeId };
  }

  return undefined;
};

/**
 * What the pointer is over, or undefined.
 *
 * Overlaps resolve to whatever is DRAWN ON TOP, which is the rule that matters
 * — picking and painting disagreeing means clicking the visible node hits the
 * one behind it.
 *
 * Under the pitched camera that was "nearest the camera", and depth decided it.
 * Square-on, every ground point shares one depth, so depth decides nothing and
 * the tie-break IS the rule. `drawNodes` sorts far-to-near, which on a uniform
 * depth is a stable no-op, so nodes paint in document order and the last one
 * lands on top. This takes the last on a tie to match.
 *
 * Found by a test rather than by reasoning: with `<=` the incumbent survived a
 * tie, so picking returned the FIRST node while painting put the last on top —
 * exactly the disagreement this comment has always warned about, introduced by
 * the very change that made depth uniform.
 */
export function pickAt(
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
  screenPoint: Point,
  /** Which cards are open. Their bodies are pickable; a closed one's is not. */
  expanded: ReadonlySet<string> = new Set(),
): Hit | undefined {
  const world = projector.unprojectGround(screenPoint);
  if (!world) return undefined;

  const nearestNode = placedNodes(scene).reduce<{ hit: Hit; depth: number } | undefined>(
    (nearest, { node, position }) => {
      const hit = hitWithin(
        node.id,
        position,
        components.get(node.component),
        world,
        expanded.has(node.id),
      );
      if (!hit) return nearest;

      const depth = projector.depthAt(position);
      // Strictly nearer, so an equal depth prefers the later node.
      if (nearest && nearest.depth < depth) return nearest;

      return { hit, depth };
    },
    undefined,
  );

  // Nodes are drawn over edges, so they win the pointer over them too.
  return nearestNode?.hit ?? nearestEdge(scene, components, resolvePositions(scene), world);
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

/**
 * The four ground points a screen rectangle covers — a trapezoid, not a
 * rectangle, which is the whole reason this is done in world space.
 *
 * Under the pitched camera a marquee dragged off the top of the screen reached
 * above the vanishing line, where no ground point existed, and the corners had
 * to be clamped to just below the horizon or the gesture silently selected
 * nothing. Square-on there is no vanishing line: every screen point maps to a
 * ground point, so the four corners go through unmodified.
 */
const groundQuad = (projector: Projector, rect: ScreenRect): Point[] => {
  const corners: Point[] = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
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

  return placedNodes(scene)
    .filter(({ position }) => insideConvex(quad, position))
    .map(({ node }) => node.id);
}

export const screenRectFrom = (from: Point, to: Point): ScreenRect => ({
  minX: Math.min(from.x, to.x),
  maxX: Math.max(from.x, to.x),
  minY: Math.min(from.y, to.y),
  maxY: Math.max(from.y, to.y),
});
