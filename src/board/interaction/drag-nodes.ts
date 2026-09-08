import { snapPoint } from "@/board/grid";
import { moveTo } from "@/board/interaction/move-command";
import { clearEdgeRoute, releaseEdgeEnd } from "@/board/interaction/route-commands";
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

  return [...moves, ...releasedRoutes(target.design, nodeIds)];
}

/**
 * What a move hands back to the router: the bend, and the moved end's own side.
 *
 * **A card that moves gives up the sides of its OWN edges, and nobody else's.**
 * That is P1 written as a mechanism — the board changes what I changed — and it
 * is the repair for the defect the E2 inversion created. Every edge is born
 * fixed now, so without this nothing ever ages a side out: after a dozen card
 * moves, half of every end on five of six boards is held to a side the cards
 * moved away from, and the lines go the long way round to reach it.
 *
 * **Measured, and it is the best of the three candidates.** Against the same
 * twelve edits, total line drawn: all-fixed 5664, releasing every side that has
 * REVERSED 4752, releasing the moved card's own ends 3492, a fully floating
 * board 3190 (`checkout.fan-out`). Releasing the reversed ones recovers the
 * length by giving back three quarters of the flips, which is floating with
 * extra steps. Releasing the moved card's own ends matches or beats a floating
 * board on five of six starters — better on `feed.read-path`, 3072 against 3576
 * — and it cannot flip an edge on a card nobody touched, because it never looks
 * at one. `docs/evidence/testbeds/stale-sides.ts`
 *
 * **Only the moved END, which is what `releaseEdgeEnd` is for.** An edge from a
 * card being dragged to one standing still has one decision that went stale and
 * one that did not: the far card has not moved, so the side facing it is as true
 * as it was. That is the same rule an arrange applies at its boundary (N9).
 *
 * The bend goes with it either way. `EdgeRoute.via` states that policy in its
 * own docstring — _"drop an edge's waypoints when either of its nodes moves —
 * translating them proportionally sounds kinder and produces a route nobody
 * chose"_ — and `via` holds world coordinates for where the card used to be.
 *
 * `keepsRoutes` turns the whole thing off, and the reason it is a preference
 * rather than a rule is that the two kinds of route want opposite things. A
 * corridor the LAYOUT wrote describes where the nodes were. A bend somebody DREW
 * is a decision, and losing it to an unrelated nudge is what stops people tuning
 * anything.
 */
const releasedRoutes = (design: Design, nodeIds: readonly string[]): Command[] => {
  const moved = new Set(nodeIds);

  return design.edges.flatMap<Command>((edge) => {
    const movedEnd = moved.has(edge.from.node)
      ? "from"
      : moved.has(edge.to.node)
        ? "to"
        : undefined;
    if (!movedEnd) return [];

    /*
     * Both ends moved together, so neither side is a decision about a layout
     * that still exists — the whole route goes.
     */
    if (moved.has(edge.from.node) && moved.has(edge.to.node)) {
      const cleared = clearEdgeRoute(design, edge.id);
      return cleared ? [cleared.command] : [];
    }

    const released = releaseEdgeEnd(design, edge.id, movedEnd);
    return released ? [released] : [];
  });
};

/** Every node's position for a design, in the shape a drag needs. */
export const dragTarget = (design: Design): DragTarget => ({
  design,
  positions: resolvePositions(design),
});
