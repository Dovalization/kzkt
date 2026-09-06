import { resolvePositions } from "@/board/layout";
import { NODE_FOOTPRINT, nodeBounds } from "@/board/node-geometry";

import type { EdgeSide } from "@/board/picking";
import type { Point, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * The four directions a card offers to grow in.
 *
 * **One click that answers two questions at once.** Adding a connected node
 * today means arming the palette, choosing, and then aiming — and the aiming is
 * a job with no judgement in it, since a node hung off this one belongs beside
 * it at the pitch everything else uses. An arrow decides the position and the
 * wiring together, leaving only WHICH component, which is the one question that
 * genuinely needs an answer and the one the palette already ranks by
 * `accepts`.
 *
 * Borrowed from draw.io's `HoverIcons`, which puts a triangle outside each side
 * of a hovered shape. Its arrows also drag, to aim at an existing node; that is
 * not built here, because pulling from a port already does exactly that.
 *
 * The one thing NOT borrowed is what the new node is. draw.io clones the source
 * shape's style, which works when a shape is a rectangle and not when it is a
 * typed component: an App Server whose arrow mints another App Server is rarely
 * what anybody meant. So the arrow decides everything except the component, and
 * the palette still answers that.
 */

/**
 * Where a node landed from an arrow sits, relative to the one it came from.
 *
 * The gaps `layeredLayout` arranges with, so a node placed this way lands where
 * an arrange would have put it — and a board built entirely out of arrows is
 * already in the shape the arrange would produce, rather than one an arrange
 * would immediately move.
 */
const REACH = { across: NODE_FOOTPRINT.width + 96, down: NODE_FOOTPRINT.height + 24 };

/** How far outside the card an arrow floats, in world units. */
const STANDOFF = 22;

/** How big the triangle is drawn, in world units, along its own axis. */
export const ARROW_REACH = 15;

export interface ConnectArrow {
  /** The side of the card it sits outside, which is the edge's own side. */
  side: EdgeSide;
  /** Where the triangle is drawn and hit-tested, in world coordinates. */
  at: Point;
  /** Where the new node's centre would go. */
  lands: Point;
}

const overlaps = (one: WorldRect, other: WorldRect): boolean =>
  one.minX < other.maxX && one.maxX > other.minX && one.minY < other.maxY && one.maxY > other.minY;

/**
 * Every direction this card can grow in, with the ones already taken left out.
 *
 * **A direction with something in it offers nothing**, which is draw.io's
 * `checkCollisions` and is the half that keeps this from being noise: an arrow
 * that would drop a card on top of another card is worse than no arrow, and a
 * board that is already full quietly stops offering. Theirs tests the strip
 * immediately outside the shape; this tests the LANDING footprint, which is the
 * question actually being asked — not "is something next to me" but "would this
 * land on something".
 *
 * It does not look for somewhere else to put it. A direction that is blocked is
 * a direction the reader can see is blocked, and an arrow that quietly placed a
 * node somewhere other than where it pointed would be lying about what it does.
 */
export const connectArrows = (design: Design, nodeId: string): ConnectArrow[] => {
  const positions = resolvePositions(design);
  const at = positions.get(nodeId);
  if (!at) return [];

  /*
   * Every card, INCLUDING this one, which costs nothing and needs no exception.
   *
   * `REACH` clears a whole footprint plus a gap on both axes, so a card is never
   * in the way of its own arrows — and the test asserts that gap rather than
   * this line, because the gap is the property that makes the exception
   * unnecessary. Shrink `REACH` below a card and the test says so, where a
   * `id !== nodeId` filter here would have silently gone on working while every
   * OTHER neighbour started blocking.
   */
  const taken = [...positions.values()].map(nodeBounds);

  // World +y is UP — `projection.ts` maps it to `centerY - …` — so "bottom" is
  // the side with the LOWER y, and an arrow pointing down reaches to −y.
  const directions: { side: EdgeSide; step: Point }[] = [
    { side: "right", step: { x: REACH.across, y: 0 } },
    { side: "left", step: { x: -REACH.across, y: 0 } },
    { side: "top", step: { x: 0, y: REACH.down } },
    { side: "bottom", step: { x: 0, y: -REACH.down } },
  ];

  const card = nodeBounds(at);
  const cardEdge = (side: EdgeSide): Point => ({
    x: side === "right" ? card.maxX : side === "left" ? card.minX : at.x,
    y: side === "top" ? card.maxY : side === "bottom" ? card.minY : at.y,
  });

  return directions.flatMap(({ side, step }) => {
    const lands = { x: at.x + step.x, y: at.y + step.y };
    if (taken.some((box) => overlaps(box, nodeBounds(lands)))) return [];

    const from = cardEdge(side);
    const unit = { x: Math.sign(step.x), y: Math.sign(step.y) };

    return [
      {
        side,
        at: { x: from.x + unit.x * STANDOFF, y: from.y + unit.y * STANDOFF },
        lands,
      },
    ];
  });
};
