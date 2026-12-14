import { buildLayeredLayout } from "./auto-layout";
import { findCrowdings, NEW_CARD } from "./clearance";
import { GRID_STEP, snapPoint } from "./grid";
import { CARD_SIZE } from "./node-geometry";

import type { SnapStep } from "./grid";
import type { Point } from "./projection";
import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * Moving a set of nodes into a shape somebody meant.
 */

/** Which edge of the selection to line up on, or which centreline. */
export type Alignment = "left" | "centreX" | "right" | "top" | "middleY" | "bottom";

/** The axis that the cards move along. */
export type Axis = "horizontal" | "vertical";

/**
 * A node's position is its top-left in world terms, so aligning RIGHT edges
 * means aligning `x + width`. Doing it on the raw position instead is the bug
 * that makes "align right" look like "align left" on equal-width cards — which
 * every card here is, so it would have gone unnoticed until the first time one
 * was not.
 */
const AXIS_OF_ALIGNMENT: Record<Alignment, Axis> = {
  left: "horizontal",
  centreX: "horizontal",
  right: "horizontal",
  top: "vertical",
  middleY: "vertical",
  bottom: "vertical",
};

const getCardSizeAlong = (alignment: Alignment): number =>
  AXIS_OF_ALIGNMENT[alignment] === "horizontal" ? CARD_SIZE.width : CARD_SIZE.height;

export function alignNodes(
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  alignment: Alignment,
): Map<string, Point> {
  const placed = nodeIds.flatMap((id) => {
    const position = positions.get(id);
    return position ? [{ id, position }] : [];
  });
  if (placed.length < 2) return new Map();

  const extent = getCardSizeAlong(alignment);
  const axis = AXIS_OF_ALIGNMENT[alignment];
  const getAlongCoordinate = (position: Point): number =>
    axis === "horizontal" ? position.x : position.y;
  const values = placed.map(({ position }) => getAlongCoordinate(position));

  const target =
    alignment === "left" || alignment === "top"
      ? Math.min(...values)
      : alignment === "right" || alignment === "bottom"
        ? Math.max(...values.map((value) => value + extent)) - extent
        : // The centreline of the whole selection, so nothing drifts toward
          // whichever node happened to be first.
          (Math.min(...values) + Math.max(...values.map((value) => value + extent))) / 2 -
          extent / 2;

  return new Map(
    placed.map(({ id, position }) => [
      id,
      axis === "horizontal" ? { x: target, y: position.y } : { x: position.x, y: target },
    ]),
  );
}

/**
 * Equal GAPS between neighbours, not equal centres.
 */
export function distributeNodes(
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  axis: Axis,
): Map<string, Point> {
  const placed = nodeIds
    .flatMap((id) => {
      const position = positions.get(id);
      return position ? [{ id, position }] : [];
    })
    .sort((left, right) =>
      axis === "horizontal"
        ? left.position.x - right.position.x
        : left.position.y - right.position.y,
    );
  if (placed.length < 3) return new Map();

  const extent = axis === "horizontal" ? CARD_SIZE.width : CARD_SIZE.height;
  const getAlongCoordinate = (entry: { position: Point }): number =>
    axis === "horizontal" ? entry.position.x : entry.position.y;

  const first = placed[0];
  const last = placed[placed.length - 1];
  if (!first || !last) return new Map();

  const length = getAlongCoordinate(last) + extent - getAlongCoordinate(first);
  const gap = (length - placed.length * extent) / (placed.length - 1);

  return new Map(
    placed.map((entry, index) => [
      entry.id,
      axis === "horizontal"
        ? { x: getAlongCoordinate(first) + index * (extent + gap), y: entry.position.y }
        : { x: entry.position.x, y: getAlongCoordinate(first) + index * (extent + gap) },
    ]),
  );
}

/**
 * The selected nodes laid out by the flow BETWEEN them, in place.
 *
 * The same layered placement an import gets, restricted to the selection and
 * then translated back onto the centre it started from — so arranging a cluster
 * tidies it where it sits rather than teleporting it to the origin, which is
 * what makes this usable on part of a board instead of only on all of it.
 *
 * Edges to nodes OUTSIDE the selection are dropped rather than honoured. They
 * would put every selected node at the same depth as its outside caller, which
 * collapses the very structure the arrange is meant to reveal.
 */
export interface FlowArrangement {
  moved: Map<string, Point>;
  /**
   * Waypoints for the edges the layout had to subdivide, in the same world the
   * positions are in — so they are translated by the same shift, or an edge
   * would be routed through where its nodes used to be.
   */
  routes: Map<string, EdgeRoute>;
  /**
   * True when every place within the shift limit would put a card on a card outside the
   * selection (N4). Nothing moves then, and the user is told why.
   */
  refused: boolean;
}

/**
 * How far an arrange may move the laid-out block to find a clear place: thirty grid
 * steps. `testbeds/arrange-overlap.ts` found a clear place within sixteen on every
 * board it tried.
 */
const MAX_SHIFT_DISTANCE = 30 * GRID_STEP;

/**
 * The nearest shift on the step's ladder at which the laid-out block crowds no card
 * outside the selection, or nothing when no place within the shift limit is clear. F5 in the
 * Phase 52 record: the block used to land on its old centre whatever sat there.
 */
const findNearestClearShift = (
  positions: ReadonlyMap<string, Point>,
  landedAt: (shift: Point) => Map<string, Point>,
  step: SnapStep,
): Point | undefined => {
  const maxShiftSteps = Math.floor(MAX_SHIFT_DISTANCE / step);
  const ladder = Array.from(
    { length: maxShiftSteps * 2 + 1 },
    (_, index) => (index - maxShiftSteps) * step,
  );
  const shifts = ladder
    .flatMap((x) => ladder.map((y) => ({ x, y })))
    .sort((one, other) => Math.hypot(one.x, one.y) - Math.hypot(other.x, other.y));

  return shifts.find((shift) => findCrowdings(positions, landedAt(shift)).length === 0);
};

/**
 * The nearest place to `wanted` where a new card crowds nothing, which is `wanted` itself when
 * that is clear, or nothing when no place within the shift limit is.
 */
export const findNearestClearSpot = (
  positions: ReadonlyMap<string, Point>,
  wanted: Point,
  step: SnapStep,
): Point | undefined => {
  const shift = findNearestClearShift(
    positions,
    (candidate) => new Map([[NEW_CARD, { x: wanted.x + candidate.x, y: wanted.y + candidate.y }]]),
    step,
  );

  return shift && { x: wanted.x + shift.x, y: wanted.y + shift.y };
};

export function buildFlowArrangement(
  design: Design,
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  step: SnapStep,
): FlowArrangement {
  const within = new Set(nodeIds);
  const placed = nodeIds.flatMap((id) => {
    const position = positions.get(id);
    return position ? [{ id, position }] : [];
  });
  if (placed.length < 2) return { moved: new Map(), routes: new Map(), refused: false };

  const subgraph: Design = {
    ...design,
    nodes: design.nodes.filter((node) => within.has(node.id)),
    edges: design.edges.filter(
      (edge) => within.has(edge.from.nodeId) && within.has(edge.to.nodeId),
    ),
  };

  const laid = buildLayeredLayout(subgraph, { step });
  const toCentre = (points: readonly Point[]): Point => ({
    x: (Math.min(...points.map((p) => p.x)) + Math.max(...points.map((p) => p.x))) / 2,
    y: (Math.min(...points.map((p) => p.y)) + Math.max(...points.map((p) => p.y))) / 2,
  });

  const before = toCentre(placed.map(({ position }) => position));
  const after = toCentre(Object.values(laid.layout));
  const delta = snapPoint({ x: before.x - after.x, y: before.y - after.y }, step);
  const landedAt = (shift: Point) =>
    new Map(
      Object.entries(laid.layout).map(([id, hint]) => [
        id,
        { x: hint.x + delta.x + shift.x, y: hint.y + delta.y + shift.y },
      ]),
    );
  const clearShift = findNearestClearShift(positions, landedAt, step);
  if (!clearShift) return { moved: new Map(), routes: new Map(), refused: true };

  const toLandedPoint = (point: Point): Point => ({
    x: point.x + delta.x + clearShift.x,
    y: point.y + delta.y + clearShift.y,
  });

  return {
    refused: false,
    moved: new Map(Object.entries(laid.layout).map(([id, hint]) => [id, toLandedPoint(hint)])),
    routes: new Map(
      Object.entries(laid.routes).map(([id, route]) => [
        id,
        { ...route, ...(route.waypoints ? { waypoints: route.waypoints.map(toLandedPoint) } : {}) },
      ]),
    ),
  };
}
