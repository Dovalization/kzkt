import { GRID_STEP } from "@/board/grid";
import { nodeBounds } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { EdgeSide as Side } from "kzkt/design/design";

/**
 * Where things sit ALONG one side of a card.
 *
 * Split out of `edge-anchors.ts` on that file's line budget, and the seam is a real one:
 * everything here answers "given a side, where on it" with no notion of an edge, a claim
 * or a document. `edge-anchors` decides WHICH side each end takes and how many share it;
 * this decides where they land once that is settled.
 *
 * It is also what `edge-slots.ts` needs and nothing else from over there, so the
 * candidate dots and the committed anchors now share a module rather than a comment
 * saying they call the same function.
 */
/**
 * Slots along one side, spread symmetrically about its centre.
 *
 * One edge sits in the middle; two sit at a third and two thirds; n divide the
 * side into n+1. The order is the caller's — it sorts along the side's own axis
 * so lines do not cross between the card and the fan — and this only decides
 * how far apart they sit.
 *
 * **This reverses the previous rule and is worth knowing why.** Each slot used
 * to ASK for the coordinate its far end sat at, and the answers were then
 * separated: an edge that wanted somewhere nobody else did got it exactly,
 * which kept a lone long edge perfectly straight. The cost is that a card's
 * ports then sit wherever the traffic happened to pull them — two edges on one
 * side bunched at whichever end their targets were, which reads as a mistake in
 * the drawing rather than as a consequence of the drawing.
 *
 * Symmetric is the call _(2026-09-05)_, and it buys back a smaller version of
 * the same straightness problem: a long horizontal segment now arrives at a slot
 * chosen without reference to where it came from, so it may step a few units
 * sideways at the very end. That step is bounded by the side's own width, and a
 * card whose ports are evenly spaced is legible in a way one whose ports drift
 * is not.
 */
export const slotsAlong = (span: { low: number; high: number }, count: number): number[] => {
  /*
   * A fixed pitch, centred — not the span cut into `count + 1`.
   *
   * Dividing the span made the spacing a function of how many edges a side
   * carries, so every dot got closer as the board grew: three on a card's short
   * side landed eighteen units apart, and a dot is sixteen across. Two units of
   * air reads as one lumpy mark rather than three, and the one under the pointer
   * grows into both its neighbours.
   *
   * `SLOT_PITCH` is a grid step, which is the same argument `LANE_PITCH` and
   * `STUB_PITCH` already make: two things a step apart read as two. Spelled as
   * `GRID_STEP` rather than borrowed from `LANE_PITCH` — the step is what all three
   * are, and reaching back into `edge-anchors` for it would make the two files
   * import each other. The span
   * only sets a CEILING now — a side with more edges than fit compresses to
   * share what room there is, which is the case that has to give way somewhere.
   */
  const room = span.high - span.low;
  const pitch = Math.min(SLOT_PITCH, room / Math.max(1, count - 1));
  const middle = (span.low + span.high) / 2;
  const first = middle - (pitch * (count - 1)) / 2;

  return Array.from({ length: count }, (_, index) => first + index * pitch);
};

/**
 * A point on a card's perimeter: which side, and how far along it.
 *
 * `along` runs 0 to 1 from the side's own start — left to right on the
 * horizontal sides, bottom to top on the vertical ones — so a slot is a
 * fraction rather than an index and a side never runs out.
 */
export const pointOnSide = (position: Point, side: Side, along: number): Point => {
  /*
   * The CARD, not the wider box the hit test uses.
   *
   * `drawnNodeBounds` adds the name above and the badge band below, and anchoring
   * there was tried: it keeps a top-side edge off the node's own label, and it
   * leaves both endpoints floating in empty space — the line stops short of the
   * card at both ends and reads as disconnected, which is a worse bug than the
   * one it fixed.
   *
   * An edge touches the card and passes BEHIND whatever decorates it. That
   * costs nothing, because the node layer draws over the edge layer already —
   * the same reason a line crossing a card disappears under it rather than
   * over it.
   *
   * The replica stack is the one thing this can no longer hide behind, and it
   * moved: `renderReplicaStacks` draws the ghosts UNDER the edges, so a busy
   * node no longer swallows the lines reaching it.
   */
  const box = nodeBounds(position);

  switch (side) {
    case "top":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.maxY };
    case "bottom":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.minY };
    case "left":
      return { x: box.minX, y: box.minY + (box.maxY - box.minY) * along };
    case "right":
      return { x: box.maxX, y: box.minY + (box.maxY - box.minY) * along };
  }
};

/**
 * Where a slot lands on a card's side, from the COORDINATE rather than a fraction.
 *
 * `pointOnSide` above takes a fraction, which is right for a caller that has one — the
 * midpoint of a side, say. A slot is not one: `slotsAlong` already returns a world
 * coordinate on the node's own axis, so normalising it against that node's box and
 * multiplying it back is a no-op in exact arithmetic and lossy in floating point. At a
 * 144-tall card it round-tripped exactly and hid; at 168 the fraction is 108/168 and a
 * slot at 24 came back as 24.000000000000014.
 *
 * Shared by the committed anchors and the candidate dots, which is the point: their
 * agreement was a comment saying they call the same function, and one of them changing
 * is exactly how that stops being true.
 */
export const pointAtSlot = (position: Point, side: Side, slot: number): Point => {
  const box = nodeBounds(position);
  const isVerticalSide = side === "left" || side === "right";

  return isVerticalSide
    ? { x: side === "right" ? box.maxX : box.minX, y: slot }
    : { x: slot, y: side === "top" ? box.maxY : box.minY };
};

/** How far a slot stays clear of a side's own corners. */
export const SLOT_INSET = GRID_STEP;

/**
 * How far apart two slots on one side sit, before the side runs out of room.
 *
 * The same step as `LANE_PITCH` and `STUB_PITCH`, and the same argument: two
 * marks a grid step apart read as two. It has to clear `PORT_RADIUS * 2` with
 * air to spare, and it does — a dot is sixteen units across, and the one under
 * the pointer doubles.
 */
const SLOT_PITCH = GRID_STEP;
