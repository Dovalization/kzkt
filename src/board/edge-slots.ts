import { type EndpointLookup } from "@/board/edge-attachments";
import { containsPoint, getCardBounds } from "@/board/node-geometry";
import {
  buildAlignedOffsets,
  getPointAtOffset,
  getPointOnSide,
  getPortOffset,
  getPortsPerSide,
  PORT_INSET,
} from "@/board/side-geometry";

import type { Point, Projector } from "@/board/projection";
import type { Design, EdgeSide } from "kzkt/design/design";

/**
 * The ports a card offers, and where they sit.
 *
 * Split from `edge-attachments` on the seam the file-size budget asked for and on
 * its own merits: that module ROUTES — it decides which side each edge takes and
 * finds a lane between them — while this one answers a smaller question that
 * only the affordance needs. What ports would this card have, and where.
 *
 * It reaches back for the machinery rather than reimplementing it, which is the
 * whole point: a previewed port and a real one go through the same `buildOffsetsAlong`
 * and the same `getPointOnSide`, so they cannot land in different places.
 */

const SIDES: EdgeSide[] = ["top", "right", "bottom", "left"];

/**
 * Which side of a card a point is nearest, measured to the side's own line.
 *
 * The pointer is usually OUTSIDE the card while a line is in the air — it is dragging an
 * end toward it — so this is the side it would cross to get in, and inside the card it is
 * the nearest wall. Distances to all four rather than a quadrant test, because a card is
 * not square in general and the diagonals would lie about a wide one.
 */
const getNearestSide = (at: Point, near: Point): EdgeSide => {
  const box = getCardBounds(at);
  const away: Record<EdgeSide, number> = {
    left: Math.abs(near.x - box.minX),
    right: Math.abs(near.x - box.maxX),
    top: Math.abs(near.y - box.maxY),
    bottom: Math.abs(near.y - box.minY),
  };

  return SIDES.reduce((nearest, side) => (away[side] < away[nearest] ? side : nearest));
};

/** The stretch of one side that slots may sit on, inset from both corners. */
const buildSideSpan = (position: Point, side: EdgeSide) => {
  const box = getCardBounds(position);

  return side === "left" || side === "right"
    ? { min: box.minY + PORT_INSET, max: box.maxY - PORT_INSET }
    : { min: box.minX + PORT_INSET, max: box.maxX - PORT_INSET };
};

/**
 * Where edges reaching for `wanted` would sit on one side of a card.
 *
 * The same span, the same `buildAlignedOffsets` and the same `getPointAtOffset` a committed
 * edge goes through, so a previewed port and a real one cannot land in
 * different places — which is the only thing that makes showing them together
 * worth doing.
 *
 * It takes the far ends rather than a COUNT as of 2026-09-09, because that is what
 * `buildAlignedOffsets` needs: a port is chosen by where the edge is going, so a preview built
 * from a count alone would draw its dots somewhere the drop does not put the line.
 */
export const buildSidePortPoints = (
  position: Point,
  side: EdgeSide,
  wanted: readonly number[],
): Point[] =>
  buildAlignedOffsets(buildSideSpan(position, side), wanted).map((slot) =>
    getPointAtOffset(position, side, slot),
  );

/**
 * Every port a card offers while an edge is in the air.
 *
 * **A dot per SIDE was the first answer and it under-reported.** A side already carrying
 * two edges was drawn with one dot at its middle, where dropping made three ports and
 * moved all of them: the user was shown a place no port would end up. Counting the side
 * and asking for `n + 1` replaced it, and showed the arrangement the release produced.
 *
 * **Both are gone, because a drop now names a PORT** _(2026-09-09)_. A side has a fixed
 * row of five that hold still, and the release writes down which one the user landed
 * on. So the arrangement a drop produces depends on where it lands, and a preview showing
 * only the ports currently in use offers no way to reach the rest — the user drags an
 * end along the side, finds no dot where they are aiming, and the release writes nothing.
 *
 * It needs neither the design nor where the held line comes from any more, which is the
 * tell that this is the simpler answer: a port is a place on a card, and the card knows
 * where its own places are.
 */
/**
 * The ports on a card that another edge has already chosen, as `side:slot` keys.
 *
 * A pinned port is the user's, and a drop on it would put two ends in one place — the file can
 * say that and the board would have to shove one. So a pinned dot is not offered while an
 * edge is in the air. A port the board gave some other edge IS offered: that edge is the
 * board's, and it moves over. `buildAlignedOffsets` places the pinned ports first, which is what makes
 * that true.
 *
 * `except` is the edge being re-pointed. Its own pinned port on this card is the dot it left
 * from, and dropping it back there has to stay possible — it is how an abandoned drag
 * writes nothing. ADR-039
 */
export const collectPinnedPorts = (
  design: Design,
  nodeId: string,
  except?: string,
): ReadonlySet<string> =>
  new Set(
    design.edges.flatMap((edge) => {
      if (edge.id === except) return [];
      const route = design.routes?.[edge.id];

      return (["from", "to"] as const).flatMap((end) => {
        const pinnedPort = route?.[end];
        return edge[end].nodeId === nodeId && pinnedPort?.slot !== undefined
          ? [`${pinnedPort.side}:${String(pinnedPort.slot)}`]
          : [];
      });
    }),
  );

export const buildCandidatePortPoints = (
  lookup: EndpointLookup,
  nodeId: string,
  /**
   * Where the pointer is, so only the side it is near offers its ports.
   *
   * A card has four sides of five, and drawing all twenty made a card being aimed at read
   * as a card covered in dots — nineteen of which the user was not considering. Absent
   * gives every side, which is what a caller with no pointer to hand should get.
   */
  near?: Point,
  /** The ports another edge pinned, from `collectPinnedPorts`. Those dots are not offered. */
  withheld: ReadonlySet<string> = new Set(),
): { side: EdgeSide; point: Point; slot: number }[] => {
  const at = lookup(nodeId)?.position;
  if (!at) return [];

  const sides = near === undefined ? SIDES : [getNearestSide(at, near)];

  return sides.flatMap((side) => {
    /*
     * EVERY port the side has, not one per edge plus one.
     *
     * It was the latter — "the ones it already carries, plus the one being offered,
     * because that is the arrangement the drop produces" — and that stopped being true
     * when a drop learned to name a port. The arrangement a drop produces now depends on
     * WHICH port it lands on, so a preview showing only the ports currently in use offers
     * no way to reach the others: the user drags an end along the side, finds no dot
     * where they are aiming, and the release writes nothing.
     *
     * A side offers five and a card four sides, so a card being aimed at draws twenty
     * dots. That is the honest count — every one of them is a place the drop can land and
     * a place the file can name — and only the one card under the pointer draws them.
     */
    const span = buildSideSpan(at, side);

    return Array.from({ length: getPortsPerSide(span) }, (_, slot) => ({
      side,
      point: getPointAtOffset(at, side, getPortOffset(span, side, slot)),
      slot,
    })).filter(({ slot }) => !withheld.has(`${side}:${String(slot)}`));
  });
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
 * `sql-store` declares none, so gating on it would make change-data-capture,
 * replication and a store feeding a search index undrawable — on a board that
 * ships a search index with no way to say how data reaches it. `ports` ranks the
 * insertion menu; it does not gate the geometry. Invariant 7.
 */
export const buildCandidatePorts = (
  lookup: EndpointLookup,
  nodeId: string,
): { side: EdgeSide; point: Point }[] => {
  const here = lookup(nodeId);
  if (!here) return [];

  return (["top", "right", "bottom", "left"] as EdgeSide[]).map((side) => ({
    side,
    point: getPointOnSide(here.position, side, 0.5),
  }));
};

/**
 * How near the pointer must be before a card shows its ports, in screen pixels.
 *
 * Screen rather than world, because "close to the cursor" is a judgement about
 * what the user can see, and a world margin would mean half a card at one zoom
 * and six at another. Measured from the card's own box, so a big card is
 * approachable from further out in world terms and the same distance in the
 * terms the user is actually using.
 */
const REVEAL_DISTANCE_PX = 72;

/**
 * How far the pointer must go before that node gives the ports back up.
 *
 * Looser than `REVEAL_DISTANCE_PX`, and the gap between them is the whole point. With
 * one threshold, the pointer tracking along a boundary crosses it over and over
 * and the ports blink; with two, entering is a decision and leaving is a
 * separate, later one. Half again is enough to cover the wobble of a hand
 * holding a drag without letting a node hold ports it is nowhere near.
 */
const RELEASE_DISTANCE_PX = REVEAL_DISTANCE_PX * 1.5;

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
export const isWithinRevealDistance = (
  position: Point,
  pointer: Point,
  projector: Projector,
  revealDistancePx: number = REVEAL_DISTANCE_PX,
): boolean => {
  const box = getCardBounds(position);
  const revealDistance = revealDistancePx / projector.getScaleAt(position);

  return (
    pointer.x >= box.minX - revealDistance &&
    pointer.x <= box.maxX + revealDistance &&
    pointer.y >= box.minY - revealDistance &&
    pointer.y <= box.maxY + revealDistance
  );
};

/**
 * The one node offering its ports while a line is in the air.
 *
 * **One, and it stays the one.** Each node used to answer `isWithinRevealDistance` for
 * itself, so every node whose reach the pointer was inside offered at once —
 * measured across the corpus starters at up to three nodes and, on
 * `feed.read-path`, a quarter of every position where any node offered at all.
 * A dozen dots of which one can take the drop says nothing about where the edge
 * is going, and the marks compete with the line that does.
 *
 * The second half is that it HOLDS. `holding` is whichever node answered last,
 * and it keeps the ports while the pointer stays inside `RELEASE_DISTANCE_PX` — a
 * looser bound than the one that won them. One threshold made tracking along a
 * boundary blink the ports on and off; two make entering and leaving separate
 * decisions, which is what draw.io's `currentFocusArea` buys and the reason it
 * keeps one shape focused rather than re-deciding per frame.
 *
 * Nearest by CENTRE among the newcomers. Boxes are one size here, so centre and
 * edge rank them the same — and the tie a centre distance cannot break is two
 * nodes stacked exactly, which is not a board anybody is aiming at.
 */
export const findCandidateNodeAt = (
  positions: ReadonlyMap<string, Point>,
  pointer: Point,
  projector: Projector,
  current: string | undefined,
  /**
   * The node the held line CANNOT land on — the card a new edge is being pulled
   * out of, or the far end of an end being re-pointed.
   *
   * It is the other card in the gesture, so the pointer starts inside its reach
   * and stays there for as long as the two are close, and the hold is what makes
   * that lethal: a card 220 apart from its neighbour keeps the ports until the
   * pointer is 204 out, which is most of the way across the card being aimed at.
   * The user hovers a port, sees no dot under the pointer, lets go, and the
   * release resolves a plain node — an edge that lands wherever the midpoint rule
   * puts it rather than where it was pointed.
   */
  unreachable?: string,
): string | undefined => {
  const offering = [...positions].filter(([id]) => id !== unreachable);

  /*
   * A card the pointer is ON takes the ports from one merely holding them.
   *
   * The hold exists to stop the ports blinking while the pointer tracks a
   * boundary, and it is right about that; what it must not do is outrank the card
   * under the hand. Overlap is refused at the gesture, so at most one card covers
   * a point and there is no tie to break.
   */
  const covering = offering.find(([, position]) => containsPoint(getCardBounds(position), pointer));
  if (covering) return covering[0];

  const retainedNodeId = current === unreachable ? undefined : current;
  const at = retainedNodeId === undefined ? undefined : positions.get(retainedNodeId);
  if (at && isWithinRevealDistance(at, pointer, projector, RELEASE_DISTANCE_PX))
    return retainedNodeId;

  return offering.reduce<{ id: string; away: number } | undefined>((nearest, [id, position]) => {
    if (!isWithinRevealDistance(position, pointer, projector)) return nearest;

    const away = Math.hypot(position.x - pointer.x, position.y - pointer.y);
    return nearest && nearest.away <= away ? nearest : { id, away };
  }, undefined)?.id;
};
