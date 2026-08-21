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
export const moveTo = (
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
