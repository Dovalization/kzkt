import { snapPoint } from "@/board/grid";
import { moveTo } from "@/board/interaction/move-command";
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
): Command[] {
  return nodeIds.flatMap((nodeId) => {
    const position = target.positions.get(nodeId);
    if (!position) return [];

    const to = snapPoint({ x: position.x + delta.x, y: position.y + delta.y }, step);
    if (to.x === position.x && to.y === position.y) return [];

    return [moveTo(target.design, nodeId, to, step)];
  });
}

/** Every node's position for a design, in the shape a drag needs. */
export const dragTargetFor = (design: Design): DragTarget => ({
  design,
  positions: resolvePositions(design),
});
