import {
  distanceToEdge,
  EDGE_HIT_DISTANCE,
  edgeAnchorPoint,
  edgeMarkBounds,
} from "./edge-geometry";
import { type EdgeMarkKind } from "./edge-marks";
import { placedNodes, resolvePositions } from "./layout";
import { nodeHitBounds, statusBadgeGroupBounds } from "./node-chrome";
import { containsPoint, stepperLayout } from "./node-geometry";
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

/**
 * What the board is currently DRAWING per node, which the pointer has to agree with:
 * how many marks each status badge row carries, and which nodes have their stepper
 * plates revealed.
 *
 * Passed in rather than derived here, because both answers depend on the solve result and
 * `pickAt` is given a scene. The caller has both, and keeping the dependency out of this
 * module is what stops a hit test needing to run the solver.
 */
export interface BoardShowing {
  /**
   * The SHAPE of each node's badge row: how many marks in each group, in order.
   *
   * A count was enough while every mark was its own target. Grouped, the pointer
   * has to know where each run starts and ends — the row is not evenly spaced —
   * so it takes the same sizes the renderer laid the discs out from.
   */
  marks?: ReadonlyMap<string, readonly number[]>;
  addressed?: ReadonlySet<string>;
  /**
   * The marks each edge is DRAWING, in the order they are drawn.
   *
   * The order is load-bearing rather than incidental: the row is packed, so a
   * mark's slot is its index in this list, and a hit test that saw a different
   * list from the painter would report the wrong disc rather than no disc.
   *
   * Kinds rather than findings — a hit test decides WHAT was pointed at, and
   * which finding that is belongs to whoever renders the answer. Passing
   * `Finding` here would put a rules-layer type in the geometry.
   */
  edgeMarks?: ReadonlyMap<string, readonly EdgeMarkKind[]>;
}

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
 * There was a `toggle` here, for the chevron that opened a card. Cards do not open
 * any more — the body is always up — so the kind is gone rather than kept as a
 * no-op. Two things it taught are worth not relearning: clicking anywhere on a card
 * cannot toggle anything, because a press is the start of a drag until it is not, so
 * it had to resolve on pointer UP and every nudge short of the move threshold
 * flipped a card; and a hit area that leads an animation is a real inconsistency the
 * pointer can feel.
 */
export type Hit =
  | { kind: "node"; nodeId: string }
  | { kind: "replicas"; nodeId: string; delta: -1 | 1 }
  /**
   * A GROUP in the status badge row, by its position in the row.
   *
   * The group rather than the disc, because a run of equally-bad marks is one claim
   * and hovering each in turn to read it is the cost grouping removes. An INDEX
   * rather than a level, because the row is packed — which levels a node has depends
   * on what is currently wrong with it. Whoever resolves this asks
   * `statusBadgeGroupsFor` for the same list the discs were drawn from, which is the
   * only way the two cannot disagree.
   */
  | { kind: "badge"; nodeId: string; index: number }
  | { kind: "port"; nodeId: string; port: string; side: "in" | "out" }
  /**
   * A disc on an edge's curve: its worst finding, or its mode.
   *
   * A KIND rather than an index, unlike a node's badge row. That row is packed,
   * so which fault the third disc shows depends on what is wrong; an edge's
   * marks sit at fixed points on the curve and each means one thing, so naming
   * them is both simpler and stable.
   */
  | { kind: "edgeBadge"; edgeId: string; mark: EdgeMarkKind }
  | { kind: "edge"; edgeId: string };

/**
 * The node a hit is ON, or nothing for the two kinds that name an edge.
 *
 * Written as one definition because it was four inline `kind !== "edge"` checks,
 * and every one of them became wrong the moment a second edge-shaped hit
 * existed: `edgeBadge` carries an `edgeId`, so "not an edge" stopped meaning
 * "has a `nodeId`". The compiler caught all four, which is the argument for the
 * union being spelled out rather than a `kind` plus an optional id — and the
 * argument for asking the question here once.
 *
 * `hoveredNodeId` is the same question about a `Hovered` and stays separate:
 * that one deliberately answers YES for a badge, because hovering a mark
 * addresses its node, and a hit on a mark is a click on the mark.
 */
export const hitNodeId = (hit: Hit | undefined): string | undefined =>
  hit && hit.kind !== "edge" && hit.kind !== "edgeBadge" ? hit.nodeId : undefined;

/**
 * Ports, then the body — the order they sit in on the face. The pointer has to
 * agree with the eye about what is on top.
 */
const hitWithin = (
  nodeId: string,
  position: Point,
  component: ComponentDef | undefined,
  world: Point,
  /** The group sizes this node's band is drawing, so only drawn runs are hittable. */
  groupSizes: readonly number[],
  /** Whether this node is hovered or selected, which is when its plates are drawn. */
  isAddressed: boolean,
): Hit | undefined => {
  const port = component
    ? portAnchors(position, component).find((anchor) => containsPoint(portBounds(anchor), world))
    : undefined;
  if (port) return { kind: "port", nodeId, port: port.key, side: port.side };

  /*
   * The plates, and only while they are DRAWN.
   *
   * `graph-layer` gates on the same condition. Ungated, the plates sit inside the card's
   * first row whether or not anything is showing there, so a tap on a touch screen —
   * where there is no hover at all — would step the count with no control in sight.
   */
  if (isAddressed) {
    const stepper = stepperLayout(position);
    if (containsPoint(stepper.minus, world)) return { kind: "replicas", nodeId, delta: -1 };
    if (containsPoint(stepper.plus, world)) return { kind: "replicas", nodeId, delta: 1 };
  }

  // The GROUP is the target, not the disc. Three reds are one claim about the
  // node, so pointing at any of them answers for all three.
  const group = groupSizes.findIndex((_, index) =>
    containsPoint(statusBadgeGroupBounds(position, groupSizes, index), world),
  );
  if (group !== -1) return { kind: "badge", nodeId, index: group };

  // The label counts as the node, so clicking a name selects it rather than falling
  // through to the board.
  if (containsPoint(nodeHitBounds(position), world)) return { kind: "node", nodeId };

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
  showing: BoardShowing = {},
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
        showing.marks?.get(node.id) ?? [],
        showing.addressed?.has(node.id) ?? false,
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
  if (nearestNode) return nearestNode.hit;

  const positions = resolvePositions(scene);

  // A disc is drawn ON the line, so it takes the pointer from it. Without this
  // a mark would be unhoverable everywhere except its outer rim, since the
  // line's own tolerance is more than twice the disc's radius.
  return (
    edgeMarkAt(scene, components, positions, world, showing.edgeMarks) ??
    nearestEdge(scene, components, positions, world)
  );
}

/** The endpoints an edge is drawn between, or nothing if either end is missing. */
const edgeSpan = (
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  positions: ReadonlyMap<string, Point>,
  edge: Scene["edges"][number],
): [Point, Point] | undefined => {
  const componentOf = (nodeId: string) => {
    const node = scene.nodes.find((each) => each.id === nodeId);
    return node ? components.get(node.component) : undefined;
  };

  const from = positions.get(edge.from.node);
  const to = positions.get(edge.to.node);
  if (!from || !to) return undefined;

  return [
    edgeAnchorPoint(from, componentOf(edge.from.node), "out", edge.from.port),
    edgeAnchorPoint(to, componentOf(edge.to.node), "in", edge.to.port),
  ];
};

/**
 * A disc on an edge under the pointer, and only where one is drawn.
 *
 * Gated on the list the RENDERER used, for the reason the stepper plates are
 * gated on being addressed: a control nobody can see must be a control nobody
 * can hit. Ungated, a row of phantom slots on every edge would swallow the
 * pointer from the line and report marks that are not there.
 *
 * Taking the list rather than re-deriving it is what makes the packing safe.
 * Slot 2 only means the third mark if both sides agree on the first two, and
 * two modules each assembling that list from findings, `edge.mode` and traffic
 * would agree right up until one of them changed.
 */
const edgeMarkAt = (
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  positions: ReadonlyMap<string, Point>,
  world: Point,
  edgeMarks: ReadonlyMap<string, readonly EdgeMarkKind[]> | undefined,
): Hit | undefined => {
  if (!edgeMarks || edgeMarks.size === 0) return undefined;

  return scene.edges.reduce<Hit | undefined>((found, edge) => {
    if (found) return found;

    const kinds = edgeMarks.get(edge.id) ?? [];
    if (kinds.length === 0) return undefined;

    const span = edgeSpan(scene, components, positions, edge);
    if (!span) return undefined;

    const index = kinds.findIndex((_, slot) => containsPoint(edgeMarkBounds(...span, slot), world));
    const mark = kinds[index];

    return mark ? { kind: "edgeBadge", edgeId: edge.id, mark } : undefined;
  }, undefined);
};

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
  const closest = scene.edges.reduce<{ edgeId: string; distance: number } | undefined>(
    (nearest, edge) => {
      const span = edgeSpan(scene, components, positions, edge);
      if (!span) return nearest;

      const distance = distanceToEdge(...span, world);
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
