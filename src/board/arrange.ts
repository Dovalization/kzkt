import { DEFAULT_LAYOUT_OPTIONS, layeredLayout } from "kzkt/design/auto-layout";

import { drawnNodeHeight } from "./node-frame";
import { NODE_FOOTPRINT } from "./node-geometry";

import type { Point } from "./projection";
import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * Moving a set of nodes into a shape somebody meant.
 *
 * **Every one of these returns positions, never a command.** The caller turns
 * them into a `batch` of `move`s, which is what makes an arrange undoable, part
 * of the diff and part of the document's history — invariant 8, and the reason
 * none of this reaches for the store.
 *
 * Alignment reads the RESOLVED positions rather than `design.layout`, so it
 * works on a node that has never been placed. That is also why this is in
 * `board/` and `layeredLayout` is in the package: the fallback for an
 * unpositioned node is a board concept, and a CLI has no opinion about it.
 */

/** Which edge of the selection to line up on, or which centreline. */
export type AlignEdge = "left" | "centreX" | "right" | "top" | "middleY" | "bottom";

export type DistributeAxis = "horizontal" | "vertical";

/**
 * A node's position is its top-left in world terms, so aligning RIGHT edges
 * means aligning `x + width`. Doing it on the raw position instead is the bug
 * that makes "align right" look like "align left" on equal-width cards — which
 * every card here is, so it would have gone unnoticed until the first time one
 * was not.
 */
const toExtent = (edge: AlignEdge): number =>
  edge === "right" || edge === "left" || edge === "centreX"
    ? NODE_FOOTPRINT.width
    : NODE_FOOTPRINT.height;

const isHorizontal = (edge: AlignEdge): boolean =>
  edge === "left" || edge === "centreX" || edge === "right";

export function alignNodes(
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  edge: AlignEdge,
): Map<string, Point> {
  const placed = nodeIds.flatMap((id) => {
    const at = positions.get(id);
    return at ? [{ id, at }] : [];
  });
  if (placed.length < 2) return new Map();

  const extent = toExtent(edge);
  const along = (at: Point): number => (isHorizontal(edge) ? at.x : at.y);
  const values = placed.map(({ at }) => along(at));

  const target =
    edge === "left" || edge === "top"
      ? Math.min(...values)
      : edge === "right" || edge === "bottom"
        ? Math.max(...values.map((value) => value + extent)) - extent
        : // The centreline of the whole selection, so nothing drifts toward
          // whichever node happened to be first.
          (Math.min(...values) + Math.max(...values.map((value) => value + extent))) / 2 -
          extent / 2;

  return new Map(
    placed.map(({ id, at }) => [
      id,
      isHorizontal(edge) ? { x: target, y: at.y } : { x: at.x, y: target },
    ]),
  );
}

/**
 * Equal GAPS between neighbours, not equal centres.
 *
 * Equal centres is the easier one and is wrong the moment two cards differ in
 * size — it leaves a wide node crowding its neighbour while the spacing reads as
 * even. Every card is 192×120 today, so the two agree; this is written for the
 * day they do not, which is cheaper now than as a correction later.
 */
export function distributeNodes(
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  axis: DistributeAxis,
): Map<string, Point> {
  const placed = nodeIds
    .flatMap((id) => {
      const at = positions.get(id);
      return at ? [{ id, at }] : [];
    })
    .sort((left, right) =>
      axis === "horizontal" ? left.at.x - right.at.x : left.at.y - right.at.y,
    );
  if (placed.length < 3) return new Map();

  const extent = axis === "horizontal" ? NODE_FOOTPRINT.width : NODE_FOOTPRINT.height;
  const at = (entry: { at: Point }): number => (axis === "horizontal" ? entry.at.x : entry.at.y);

  const first = placed[0];
  const last = placed[placed.length - 1];
  if (!first || !last) return new Map();

  const span = at(last) + extent - at(first);
  const gap = (span - placed.length * extent) / (placed.length - 1);

  return new Map(
    placed.map((entry, index) => [
      entry.id,
      axis === "horizontal"
        ? { x: at(first) + index * (extent + gap), y: entry.at.y }
        : { x: entry.at.x, y: at(first) + index * (extent + gap) },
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
   * positions are in — so they are translated by the same offset, or an edge
   * would be routed through where its nodes used to be.
   */
  routes: Map<string, EdgeRoute>;
}

export function arrangeByFlow(
  design: Design,
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
): FlowArrangement {
  const within = new Set(nodeIds);
  const placed = nodeIds.flatMap((id) => {
    const at = positions.get(id);
    return at ? [{ id, at }] : [];
  });
  if (placed.length < 2) return { moved: new Map(), routes: new Map() };

  const subgraph: Design = {
    ...design,
    nodes: design.nodes.filter((node) => within.has(node.id)),
    edges: design.edges.filter((edge) => within.has(edge.from.node) && within.has(edge.to.node)),
  };

  const laid = layeredLayout(subgraph, {
    ...DEFAULT_LAYOUT_OPTIONS,
    // What a node DRAWS, which is not its card: the name sits above it and the
    // status marks below. `node-frame.ts` measures the same thing for the
    // pointer, and a layout that reserved only the card would overlap both.
    nodeSize: { width: NODE_FOOTPRINT.width, height: drawnNodeHeight() },
  });
  const toCentre = (points: readonly Point[]): Point => ({
    x: (Math.min(...points.map((p) => p.x)) + Math.max(...points.map((p) => p.x))) / 2,
    y: (Math.min(...points.map((p) => p.y)) + Math.max(...points.map((p) => p.y))) / 2,
  });

  const before = toCentre(placed.map(({ at }) => at));
  const after = toCentre(Object.values(laid.layout));
  const shift = (point: Point): Point => ({
    x: point.x + before.x - after.x,
    y: point.y + before.y - after.y,
  });

  return {
    moved: new Map(Object.entries(laid.layout).map(([id, hint]) => [id, shift(hint)])),
    routes: new Map(
      Object.entries(laid.routes).map(([id, route]) => [
        id,
        { ...route, ...(route.via ? { via: route.via.map(shift) } : {}) },
      ]),
    ),
  };
}
