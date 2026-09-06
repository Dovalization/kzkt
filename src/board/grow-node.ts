import { resolvePositions } from "@/board/layout";
import { NODE_FOOTPRINT, nodeBounds } from "@/board/node-geometry";

import type { EdgeSide } from "@/board/picking";
import type { Point, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * Where a node grown off one side of a card would go.
 *
 * **A port dot does two things, and this is the second one.** Dragging from it
 * puts an edge in the air and you say what it reaches; CLICKING it says the same
 * thing about a node that does not exist yet, and the direction you clicked is
 * where it belongs. Adding a connected node is then two clicks — the dot, then a
 * component — where it was arm, choose, aim.
 *
 * The aiming is what this removes, and it was a job with no judgement in it: a
 * node hung off this one belongs beside it at the pitch everything else uses.
 *
 * ── Where this came from ─────────────────────────────────────
 *
 * draw.io's `HoverIcons` puts four triangles outside a hovered shape that do
 * exactly this. They were built here as a fifth mark on the card and then folded
 * into the port dots instead, which is strictly better: the dot was already the
 * place you start a connection, so "click it instead of dragging it" adds a
 * gesture rather than a thing to look at. Their arrows also drag, to aim at an
 * existing node — which is what the dot's drag already was.
 *
 * What is NOT borrowed is what the new node is. draw.io clones the source
 * shape's style, which works when a shape is a rectangle and not when it is a
 * typed component: an App Server whose click mints another App Server is rarely
 * what anybody meant. So the click settles everything except the component, and
 * the palette answers that — ranked by the same port's `accepts` a drag uses.
 */

/**
 * How far a grown node sits from the one it came from.
 *
 * The gaps `layeredLayout` arranges with, so a node placed this way lands where
 * an arrange would have put it — a board built entirely of clicks is already in
 * the shape an arrange would produce, rather than one it would immediately move.
 */
const REACH = { across: NODE_FOOTPRINT.width + 96, down: NODE_FOOTPRINT.height + 24 };

const overlaps = (one: WorldRect, other: WorldRect): boolean =>
  one.minX < other.maxX && one.maxX > other.minX && one.minY < other.maxY && one.maxY > other.minY;

/**
 * The free spot one side of a card, or nothing when something is already there.
 *
 * **Nothing means the caller asks where instead**, which is what keeps a dot
 * from having two different-looking outcomes: a click always opens the palette,
 * and all a blocked direction costs is that you place the answer yourself. It is
 * draw.io's `checkCollisions` with somewhere to fall back to — they hide the
 * arrow, which they can afford because the arrow is the only thing that mark
 * does, and this dot has a drag to get on with.
 *
 * It does not hunt for a free spot nearby. A click named a direction, and
 * landing a node somewhere other than the direction named would be worse than
 * asking.
 *
 * Every card is tested including the one being grown from, with no exception for
 * itself: `REACH` clears a whole footprint on both axes. `grow-node.test.ts`
 * asserts that gap rather than an exception, because the gap is the property
 * that makes an exception unnecessary — shrink `REACH` and the test says so.
 */
export const landingSpot = (design: Design, nodeId: string, side: EdgeSide): Point | undefined => {
  const positions = resolvePositions(design);
  const at = positions.get(nodeId);
  if (!at) return undefined;

  // World +y is UP — `projection.ts` maps it to `centerY - …` — so the side
  // called "top" is the one with the GREATER y.
  const step: Point =
    side === "right"
      ? { x: REACH.across, y: 0 }
      : side === "left"
        ? { x: -REACH.across, y: 0 }
        : side === "top"
          ? { x: 0, y: REACH.down }
          : { x: 0, y: -REACH.down };

  const lands = { x: at.x + step.x, y: at.y + step.y };
  const footprint = nodeBounds(lands);

  return [...positions.values()].some((position) => overlaps(nodeBounds(position), footprint))
    ? undefined
    : lands;
};
