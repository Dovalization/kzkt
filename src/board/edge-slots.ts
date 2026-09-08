import {
  claimSides,
  type EndpointLookup,
  pointOnSide,
  SLOT_INSET,
  slotsAlong,
} from "@/board/edge-anchors";
import { nodeBounds } from "@/board/node-geometry";

import type { Point, Projector } from "@/board/projection";
import type { Design, EdgeSide as Side } from "kzkt/design/design";

/**
 * The ports a card offers, and where they sit.
 *
 * Split from `edge-anchors` on the seam the file-size budget asked for and on
 * its own merits: that module ROUTES — it decides which side each edge takes and
 * finds a corridor between them — while this one answers a smaller question that
 * only the affordance needs. What ports would this card have, and where.
 *
 * It reaches back for the machinery rather than reimplementing it, which is the
 * whole point: a previewed port and a real one go through the same `slotsAlong`
 * and the same `pointOnSide`, so they cannot land in different places.
 */

/**
 * Where `count` edges would sit on one side of a card.
 *
 * The same span, the same `slotsAlong` and the same `pointOnSide` a committed
 * edge goes through, so a previewed port and a real one cannot land in
 * different places — which is the only thing that makes showing them together
 * worth doing.
 */
export const sideSlots = (position: Point, side: Side, count: number): Point[] => {
  const box = nodeBounds(position);
  const isVerticalSide = side === "left" || side === "right";
  const span = isVerticalSide
    ? { low: box.minY + SLOT_INSET, high: box.maxY - SLOT_INSET }
    : { low: box.minX + SLOT_INSET, high: box.maxX - SLOT_INSET };

  return slotsAlong(span, count).map((slot) =>
    pointOnSide(
      position,
      side,
      isVerticalSide
        ? (slot - box.minY) / (box.maxY - box.minY)
        : (slot - box.minX) / (box.maxX - box.minX),
    ),
  );
};

/**
 * Every port a card would have while an edge is in the air — the ones it
 * already carries, plus the one being offered.
 *
 * **A dot per SIDE was the first answer and it under-reported.** A side already
 * carrying two edges was drawn with one dot at its middle, where dropping made
 * three ports and moved all of them: the reader was shown a place no port would
 * end up. Counting the side and asking for `n + 1` shows the arrangement the
 * release produces, which is the only version worth previewing.
 *
 * Every slot on a side does the same thing — a fixed side names the side, not the slot,
 * and which one the new edge takes is the router's to decide from the ordering.
 * What the extra dots say is where the side is GOING, and the pending line says
 * which of them the edge in hand will occupy.
 */
export const candidateSlots = (
  design: Design,
  lookup: EndpointLookup,
  nodeId: string,
): { side: Side; point: Point }[] => {
  const at = lookup(nodeId)?.position;
  if (!at) return [];

  const alreadyOnSide = claimSides(design, lookup).reduce<Map<Side, number>>(
    (counted, claim) =>
      claim.nodeId === nodeId
        ? counted.set(claim.side, (counted.get(claim.side) ?? 0) + 1)
        : counted,
    new Map(),
  );

  return (["top", "right", "bottom", "left"] as Side[]).flatMap((side) =>
    sideSlots(at, side, (alreadyOnSide.get(side) ?? 0) + 1).map((point) => ({ side, point })),
  );
};

/**
 * Which sides of a node an edge could be dragged FROM, and where each sits.
 *
 * **The affordance has to match the board, and for a while it did not.** Ports
 * were drawn on the left and right only — `portAnchors`, unchanged since before
 * anchors went to four sides — so a card offered two places to start a drag
 * while its existing edges demonstrably left from four. The dots contradicted
 * the lines beside them.
 *
 * **Nothing narrows the list any more, and two things that did are worth knowing
 * went deliberately.** Sides already RECEIVING went with the side-wide direction
 * rule: an edge may leave a side another edge arrives on, because the two get
 * different ports. The archetype's own `out` sides went with the table itself.
 *
 * The tempting third is `component.ports.out`, and it is the one to leave alone.
 * `storage.sql` declares none, so gating on it would make change-data-capture,
 * replication and a store feeding a search index undrawable — on a board that
 * ships a search index with no way to say how data reaches it. `ports` ranks the
 * insertion menu; it does not gate the geometry. Invariant 7.
 */
export const candidateAnchors = (
  lookup: EndpointLookup,
  nodeId: string,
): { side: Side; point: Point }[] => {
  const here = lookup(nodeId);
  if (!here) return [];

  return (["top", "right", "bottom", "left"] as Side[]).map((side) => ({
    side,
    point: pointOnSide(here.position, side, 0.5),
  }));
};

/**
 * How near the pointer must be before a card shows its ports, in screen pixels.
 *
 * Screen rather than world, because "close to the cursor" is a judgement about
 * what the reader can see, and a world margin would mean half a card at one zoom
 * and six at another. Measured from the card's own box, so a big card is
 * approachable from further out in world terms and the same distance in the
 * terms the reader is actually using.
 */
const REVEAL_REACH = 72;

/**
 * How far the pointer must go before that node gives the ports back up.
 *
 * Looser than `REVEAL_REACH`, and the gap between them is the whole point. With
 * one threshold, the pointer tracking along a boundary crosses it over and over
 * and the ports blink; with two, entering is a decision and leaving is a
 * separate, later one. Half again is enough to cover the wobble of a hand
 * holding a drag without letting a node hold ports it is nowhere near.
 */
const RELEASE_REACH = REVEAL_REACH * 1.5;

/**
 * Whether a card is close enough to the pointer to be worth offering.
 *
 * **Every card wearing every port is the state this exists to stop.** During a
 * drag each card shows the ports it has plus the one on offer, which is right
 * for the card being aimed at and noise on the eleven that are not: a board of
 * forty dots says nothing about where the edge is going, and the marks compete
 * with the line that does.
 *
 * The renderer and the hit test both ask, which is the whole point — a card
 * drawn without ports must not quietly keep them as targets.
 */
export const offersPorts = (
  position: Point,
  pointer: Point,
  projector: Projector,
  screenReach: number = REVEAL_REACH,
): boolean => {
  const box = nodeBounds(position);
  const reach = screenReach / projector.scaleAt(position);

  return (
    pointer.x >= box.minX - reach &&
    pointer.x <= box.maxX + reach &&
    pointer.y >= box.minY - reach &&
    pointer.y <= box.maxY + reach
  );
};

/**
 * The one node offering its ports while a line is in the air.
 *
 * **One, and it stays the one.** Each node used to answer `offersPorts` for
 * itself, so every node whose reach the pointer was inside offered at once —
 * measured across the corpus starters at up to three nodes and, on
 * `feed.read-path`, a quarter of every position where any node offered at all.
 * A dozen dots of which one can take the drop says nothing about where the edge
 * is going, and the marks compete with the line that does.
 *
 * The second half is that it HOLDS. `holding` is whichever node answered last,
 * and it keeps the ports while the pointer stays inside `RELEASE_REACH` — a
 * looser bound than the one that won them. One threshold made tracking along a
 * boundary blink the ports on and off; two make entering and leaving separate
 * decisions, which is what draw.io's `currentFocusArea` buys and the reason it
 * keeps one shape focused rather than re-deciding per frame.
 *
 * Nearest by CENTRE among the newcomers. Boxes are one size here, so centre and
 * edge rank them the same — and the tie a centre distance cannot break is two
 * nodes stacked exactly, which is not a board anybody is aiming at.
 */
export const candidateNodeAt = (
  positions: ReadonlyMap<string, Point>,
  pointer: Point,
  projector: Projector,
  current: string | undefined,
): string | undefined => {
  const held = current === undefined ? undefined : positions.get(current);
  if (held && offersPorts(held, pointer, projector, RELEASE_REACH)) return current;

  return [...positions].reduce<{ id: string; away: number } | undefined>(
    (nearest, [id, position]) => {
      if (!offersPorts(position, pointer, projector)) return nearest;

      const away = Math.hypot(position.x - pointer.x, position.y - pointer.y);
      return nearest && nearest.away <= away ? nearest : { id, away };
    },
    undefined,
  )?.id;
};
