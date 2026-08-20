import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * `move` REPLACES the hint rather than merging into it, so `layer` and any
 * renderer extras are dropped unless carried across — which is invisible from a
 * call site that only means to change a position.
 */
export const moveTo = (
  design: Pick<Design, "layout">,
  nodeId: string,
  at: Point,
  layer?: number,
): Command => ({
  op: "move",
  nodeId,
  to: {
    ...design.layout?.[nodeId],
    x: at.x,
    y: at.y,
    ...(layer === undefined ? {} : { layer }),
  },
});
