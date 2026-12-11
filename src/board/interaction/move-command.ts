import { snapPoint } from "@/board/grid";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * `move` REPLACES the hint rather than merging into it, so `layer` and any
 * renderer extras are dropped unless carried across — which is invisible from a
 * call site that only means to change a position.
 *
 * **Snapping happens HERE**, in the one funnel every position change goes
 * through, rather than at the two call sites. A snap somebody has to remember
 * is a snap somebody forgets, and the whole value of quantised coordinates is
 * that there is no way to write an unquantised one.
 *
 * Idempotent, which is what lets the layer commands pass a position straight
 * back through: a point already on the grid snaps to itself.
 */
export const planMove = (
  design: Pick<Design, "layout">,
  nodeId: string,
  at: Point,
  step: SnapStep,
  layer?: number,
): Command => ({
  op: "move",
  nodeId,
  to: {
    ...design.layout?.[nodeId],
    ...snapPoint(at, step),
    ...(layer === undefined ? {} : { layer }),
  },
});

/**
 * The `move`s that take a set of nodes to new positions.
 *
 * Skips the nodes already there, so an arrange that changes nothing dispatches
 * nothing and leaves no history entry. The comparison is against the SNAPPED
 * target rather than the raw one: `buildLayeredLayout` centres a column on
 * `(row - (n - 1) / 2) × 168`, which is a half-step for an even column, and
 * `buildFlowArrangement` then translates the whole thing by an arbitrary offset to
 * keep the cluster where it sat — so the positions arriving here are routinely
 * off the ladder a drag snaps to.
 *
 * Shared by the arrange panel and the bar's own auto-layout, which is the point:
 * two implementations of "move these, snapped" is how one of them stops
 * snapping.
 */
export const planMoves = (
  design: Pick<Design, "layout">,
  from: ReadonlyMap<string, Point>,
  to: ReadonlyMap<string, Point>,
  step: SnapStep,
): Command[] =>
  [...to.entries()].flatMap((entry) => {
    const [nodeId, at] = entry;
    const before = from.get(nodeId);
    const after = snapPoint(at, step);
    if (before && before.x === after.x && before.y === after.y) return [];

    return [planMove(design, nodeId, after, step)];
  });
