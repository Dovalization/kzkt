import { snapPoint } from "@/board/grid";
import { moveTo } from "@/board/interaction/move-command";
import { dropEdgeWaypoints } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Moving nodes with the pointer.
 *
 * Extracted from `viewport-controls.ts` on the merits rather than for a line
 * count: **this is not viewport control.** Panning, zooming and picking are
 * about where the camera is; this is about where the design is, and it lived
 * beside them only because one pointer handler dispatches both.
 *
 * A plain function over its inputs, so the interesting part — which frames
 * produce a command and which do not — is testable without a canvas, a store or
 * a pointer.
 */

export interface DragTarget {
  design: Design;
  /** Every node's position, since `design.layout` is sparse and dragging is not. */
  positions: ReadonlyMap<string, Point>;
}

/**
 * The commands one frame of a drag produces, which is often none.
 *
 * **Emitting only when the SNAPPED target moved is what makes snapping work.**
 * The delta is cumulative from the gesture's last world point, so snapping and
 * emitting unconditionally means a node never moves at all: each frame's few
 * units round back to the cell it already occupies while the gesture's anchor
 * walks off under the cursor.
 *
 * Returning nothing is therefore the common case mid-cell, and the caller
 * leaves its anchor where it is — which is what lets a slow drag accumulate
 * until it crosses a boundary, and then move the whole selection together.
 */
export function nodeDragCommands(
  target: DragTarget,
  nodeIds: readonly string[],
  delta: Point,
  step: Parameters<typeof snapPoint>[1],
  keepsRoutes = false,
): Command[] {
  const moves = nodeIds.flatMap((nodeId) => {
    const position = target.positions.get(nodeId);
    if (!position) return [];

    const to = snapPoint({ x: position.x + delta.x, y: position.y + delta.y }, step);
    if (to.x === position.x && to.y === position.y) return [];

    return [moveTo(target.design, nodeId, to, step)];
  });

  if (moves.length === 0 || keepsRoutes) return moves;

  return [...moves, ...droppedWaypoints(target.design, nodeIds)];
}

/**
 * The waypoints a move invalidates.
 *
 * `EdgeRoute.via` states this policy in its own docstring — _"the policy is to
 * drop an edge's waypoints when either of its nodes moves — translating them
 * proportionally sounds kinder and produces a route nobody chose"_ — and
 * nothing implemented it, because until auto-layout learned to subdivide a long
 * edge, nothing wrote a `via` for a move to invalidate.
 *
 * Only where there is something to drop, so an ordinary drag on a board with no
 * routes at all still dispatches exactly the moves it always did — and only the
 * BEND, so an edge somebody also pinned keeps the sides it was pinned to.
 *
 * `keepsRoutes` turns it off, and the reason it is a preference rather than a
 * rule is that the two kinds of route want opposite things. A corridor the
 * LAYOUT wrote describes where the nodes were, and once they move it describes
 * nothing. A bend somebody DREW is a decision, and losing it to an unrelated
 * nudge is what stops people tuning anything.
 */
const droppedWaypoints = (design: Design, nodeIds: readonly string[]): Command[] => {
  const moved = new Set(nodeIds);

  return design.edges.flatMap<Command>((edge) => {
    if (!moved.has(edge.from.node) && !moved.has(edge.to.node)) return [];

    const dropped = dropEdgeWaypoints(design, edge.id);
    return dropped ? [dropped] : [];
  });
};

/** Every node's position for a design, in the shape a drag needs. */
export const dragTarget = (design: Design): DragTarget => ({
  design,
  positions: resolvePositions(design),
});
