import { LABEL_HEIGHT, nodeBounds, type WorldRect } from "./node-geometry";

import type { Point } from "./projection";

/**
 * What sits AROUND a node's card: the label line above it, and the status badge row below.
 *
 * Split out of `node-geometry` when that file passed its line budget, and the seam is a
 * real one rather than a size convenience: everything left in there is INSIDE the card —
 * the meter, the body rows, the stepper — while these are the two bands that frame it.
 * That is also the reading order the whole layout is built on: identity above, mechanism
 * inside, consequences below.
 *
 * `nodeHitBounds` lives here because it is the union of all three, and it is the chrome
 * that decides how far past the card the pointer reaches.
 *
 * Derived from `nodeBounds`, which is the whole of the dependency and runs one way.
 */

/**
 * The label line, above the card: the type mark and the name.
 *
 * Left-aligned with the card's own edge, so a column of nodes reads as a column of
 * labels rather than as text floating at three different indents.
 *
 * ── The count is not here any more ───────────────────────────
 *
 * It was, in a pill hanging in the LEFT MARGIN with its stepper stacked beneath it,
 * and that is the sixth placement it has had. What was wrong with it was structural
 * rather than a matter of taste, which is why nudging it never settled anything: the
 * margin column gave a node THREE left edges — the pill at one x, the card at another,
 * the name aligned to the card — so the silhouette was ragged, and on a board with
 * nodes close together the column crowded the gap between two cards.
 *
 * `replicas` is a body row now, which is what it always was: a label and a value, the
 * one difference being that you can change it. Nothing floats outside the card.
 *
 * Every earlier position is recorded at `stepperLayout`, because each failed for its
 * own reason and rediscovering them would be expensive.
 *
 * A name still has no width budget at all, which is what the move out here bought and
 * is unaffected by the count leaving: nothing sits to the right of it, so it can
 * overrun the card and nothing breaks. That DELETED the measure-and-ellipsise
 * machinery rather than tuning it.
 */
const LABEL = { gap: 8, height: LABEL_HEIGHT, iconGap: 6 };

export const TYPE_ICON_RADIUS = 9;

/** How far the label reaches above the card. */
const LABEL_STACK_HEIGHT = LABEL.gap + LABEL.height;

const labelCentreY = (position: Point): number =>
  nodeBounds(position).maxY + (LABEL.gap + LABEL.height / 2);

export const typeIconCentre = (position: Point): Point => ({
  x: nodeBounds(position).minX + TYPE_ICON_RADIUS,
  y: labelCentreY(position),
});

/** Left-anchored, starting where the mark ends. */
export const nameAnchor = (position: Point): Point => ({
  x: typeIconCentre(position).x + (TYPE_ICON_RADIUS + LABEL.iconGap),
  y: labelCentreY(position),
});

/**
 * The status badge: the one mark that says something is wrong here.
 *
 * ── Why it still exists ──────────────────────────────────────
 *
 * Because it is the only status channel readable without reading. The card writes
 * the status out in words now that the body is always up, but a word is a thing you
 * stop and read at one node; this is what carries across a board of twenty. The only
 * other board-wide channel is a hue — the card's outline — and hue alone is a three-
 * luminance difference: against a deuteranope response `healthy` is 157 and
 * `saturated` is 154.
 *
 * ── Why it is below the card ─────────────────────────────────
 *
 * It overhung the card's top-right corner, which was free when a header row lived
 * there. The meter runs edge to edge across that band now, so the disc was sitting
 * on the `shedAbove` tick — the same collision that stops the replica pill taking
 * that corner. It moved to the label line next, which fixed the overlap and put a
 * warning in among the node's identity.
 *
 * Below the card is where it belongs, and the reason is the reading order the rest
 * of the layout already has: IDENTITY above the card, MECHANISM inside it, and
 * CONSEQUENCES below. A warning is not part of what a node is, and it is not one of
 * its controls.
 *
 * It also has the whole width down here rather than a corner, and the row now carries the
 * status and every fault rather than one badge.
 *
 * This note used to list `breakerOpen` as a second thing wanting the space — "no
 * representation on any surface" — which was true and misleading enough that it sent a
 * reader looking for the wiring. There was none: the field was hardcoded `false`, no `Edge`
 * declared a breaker, and nothing read it. It has been deleted; `EdgeState` records why, and
 * why the honest version is a Rule rather than a solver output.
 *
 * What DOES still want this space is a NODE's rule findings. Edges have theirs now — a disc
 * at the middle of the curve, coloured by severity, naming its finding on hover — and the
 * node half is the same claim about the other kind of subject. It is still worth doing and
 * it is no longer urgent: `edge-layer` and `edge-finding-tooltip` are the pattern to copy,
 * and the only new question is packing, since this band is already carrying the status and
 * every fault and a finding would be competing for the same four slots.
 *
 * The band is the full width of the card rather than a corner, which is what makes
 * it a place a second mark can go.
 */
const BAND = {
  radius: 9,
  gap: 7,
  /**
   * Between two discs' edges. Tight on purpose: the badges are one reading — "here is
   * everything wrong with this node" — and spacing them like separate objects made a node
   * with three of them look like three unrelated marks that happened to line up.
   *
   * It does not need to be wide to separate them, because each disc is stroked in the field
   * colour: there is already a ring of board between any two.
   */
  spacing: 3,
};

export const STATUS_BADGE_RADIUS = BAND.radius;

/**
 * The status badge row: a row of badges under the card, one per thing gone wrong.
 *
 * It held exactly one badge, and the note here said what it was waiting for — "a band
 * that can hold a row of badges is why this is worth the move". This is that: the status
 * mark leads and the faults follow it.
 *
 * The faults CAME OUT of the card body to get here. `errors 84%` sat two rows under a
 * status of `failing` and one row above a badge already saying the same thing, so the
 * card stated one fact three ways. A mark plus a hover that names it and gives its
 * figure says it once, and it frees a row for something that is not a restatement.
 *
 * Left to right from the card's own left edge, so the row grows rightward into empty
 * board and a node with one mark starts at the same x as a node with four.
 */
export const statusBadgeCentre = (position: Point, index: number): Point => {
  const card = nodeBounds(position);

  return {
    x: card.minX + BAND.radius + index * (BAND.radius * 2 + BAND.spacing),
    y: card.minY - (BAND.gap + BAND.radius),
  };
};

/** A mark's own hit area — what a hover tooltip is anchored to. */
export const statusBadgeBounds = (position: Point, index: number): WorldRect => {
  const centre = statusBadgeCentre(position, index);

  return {
    minX: centre.x - BAND.radius,
    maxX: centre.x + BAND.radius,
    minY: centre.y - BAND.radius,
    maxY: centre.y + BAND.radius,
  };
};

/**
 * What the pointer treats as the node, which includes its label and its badges.
 *
 * Both are drawn outside the card and both belong to it — clicking a name or a warning
 * and having nothing happen would be a wart. So picking uses this and drawing uses
 * `nodeBounds`. It is the one place in this module where painter and picker deliberately
 * disagree, and the disagreement is one-directional: the pickable region is never
 * smaller than what was painted.
 *
 * It no longer reaches LEFT. It did, for the replica pill in the margin, and the count
 * is a body row now.
 */
export const nodeHitBounds = (position: Point): WorldRect => {
  const card = nodeBounds(position);

  return {
    ...card,
    maxY: card.maxY + LABEL_STACK_HEIGHT,
    minY: card.minY - (BAND.gap + BAND.radius * 2),
  };
};
