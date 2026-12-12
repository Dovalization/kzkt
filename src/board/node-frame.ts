import { CREST_RISE, getCardBounds } from "./node-geometry";

import type { Point, WorldRect } from "./projection";

/**
 * What sits AROUND a node's card: the label line above it, and the status badge row below.
 *
 * Separate from `node-geometry` because everything in there is INSIDE the card — the
 * meter, the body rows, the stepper — while these are the two bands that frame it.
 * That is also the reading order the whole layout is built on: identity above, mechanism
 * inside, consequences below.
 *
 * `nodeHitBounds` lives here because it is the union of all three, and it is the frame
 * that decides how far past the card the pointer reaches.
 *
 * Derived from `getCardBounds`, which is the whole of the dependency and runs one way.
 */

/**
 * ── The label line is gone ───────────────────────────────────
 *
 * It held the type mark and the name, above the card, and both left with the crest
 * _(2026-09-08)_. The crest is a 58-unit disc astride the card's top edge, rising 16
 * above it, where the label band sat at 8 to 26 — so they wanted the same space and the
 * crest won. The name moved INSIDE the card, below the crest's dip
 * (`node-geometry.ts`'s `getLabelPoint`), and the type icon was simply deleted: the crest
 * says what kind of thing this is, and two type marks on one node is the restatement the
 * errors row came out of the body to avoid.
 *
 * What that cost is written where it is paid — a name has a width budget again, which is
 * the one thing moving the label outside the card had bought. `BODY.labelHeight` states it.
 *
 * Every earlier position of the replica count is recorded at `buildStepperLayout`, because
 * each failed for its own reason and rediscovering them would be expensive.
 */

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
 * A node's rule findings land here too now, leading the row. That was the last subject
 * kind with no board channel, and packing turned out to be the whole of the question:
 * with a status, three faults and a finding the band can carry five marks, which is why
 * they are grouped by level rather than merely listed.
 *
 * The band is the full width of the card rather than a corner, which is what makes
 * it a place a row of marks can go.
 */
const BADGE_ROW = {
  radius: 11,
  gap: 7,
  /**
   * Between two discs' edges INSIDE a group. One fixed pitch, and the discs do not touch.
   *
   * It was -4, an overlap that made a run read as stacked coins. Two marks with the same
   * glyph then read as one wide mark: a failing node's status and its errors drew as "××"
   * _(changed 2026-12-12)_. The group still reads as a run, because the gap between groups
   * is three times this one.
   */
  spacing: 3,
  /**
   * Between two GROUPS, against 3 within one.
   *
   * The gap is what makes the grouping visible at all. Three reds spaced like
   * everything else are three marks that happen to share a colour; the same
   * three closed up, with air before the amber one, read as a run — and a run
   * is what the hover then targets as a unit.
   *
   * Nine rather than something larger because the whole band still has to read
   * as one row belonging to one card. Past about twelve the groups start looking
   * like separate rows.
   */
  groupGap: 9,
};

export const STATUS_BADGE_RADIUS = BADGE_ROW.radius;

/**
 * How much of a disc its glyph takes up.
 *
 * It was derived from the overlap, the width of a covered disc that stayed in view.
 * No disc covers another now, so the glyph takes the cap that the derivation had:
 * more than this and the glyph is bigger than the mark that it sits in.
 */
export const STATUS_BADGE_GLYPH_RATIO = 0.55;

/**
 * The status word: the status badge's name, written beside its disc.
 *
 * The statuses that pair with no figure (`STATUS_SHARES` in `node-figures.ts`) left the
 * card with no word in the worst trouble: a red card at "Utilisation 7%" said nothing
 * about why. The word goes in the badge row, so the body keeps its three figures
 * _(2026-12-12, UI.md)_.
 *
 * The board's text is one monospace face, so a word's width is its length times one
 * advance. Martian Mono's advance is 0.70 of its size, measured in the browser, and the
 * system monospace faces after it are narrower. A narrower face leaves a gap before the
 * next disc, which is safe. A wider face would run the word into it.
 */
export const STATUS_WORD = {
  fontSize: 10,
  /** The advance of one character, as a share of the font size. */
  advance: 0.7,
  /** Between the disc's edge and the word, and between the word and the next disc. */
  gap: 4,
};

/** How wide a status word is, in world units. */
export const getStatusWordWidth = (word: string): number =>
  word.length * STATUS_WORD.fontSize * STATUS_WORD.advance;

/**
 * What a node's badge row holds, which is everything its layout reads.
 *
 * The group sizes, worst group first, and where the status mark sits with the width of
 * the word beside it. The picker, the hover, the discs, the glyphs and the word all read
 * this one shape, so no two of them can put a mark in different places.
 */
export interface BadgeRowShape {
  groupCounts: readonly number[];
  statusWord?: { groupIndex: number; memberIndex: number; width: number };
}

/** The room that the status word takes in the row: the word and a gap on each side. */
const getStatusWordRoom = (shape: BadgeRowShape, groupIndex: number): number =>
  shape.statusWord?.groupIndex === groupIndex ? shape.statusWord.width + STATUS_WORD.gap * 2 : 0;

/**
 * The status badge row: a row of badges under the card, GROUPED by how bad they are.
 *
 * It held exactly one badge, and the note here said what it was waiting for — "a band
 * that can hold a row of badges is why this is worth the move". This is that, twice
 * over: the marks arrived, and then they learned to cluster.
 *
 * The faults CAME OUT of the card body to get here. `errors 84%` sat two rows under a
 * status of `failing` and one row above a badge already saying the same thing, so the
 * card stated one fact three ways. A mark plus a hover that names it and gives its
 * figure says it once, and it frees a row for something that is not a restatement.
 *
 * Left to right from the card's own left edge, so the row grows rightward into empty
 * board and a node with one mark starts at the same x as a node with four.
 */
const BADGE_PITCH = BADGE_ROW.radius * 2 + BADGE_ROW.spacing;

/**
 * How wide one group actually is: its discs, and the status word if the group holds it.
 *
 * Written out rather than `size * BADGE_PITCH`: a single disc is `2r` across, not one
 * step, and the shorthand slid the next group on top of this one while the discs overlapped.
 */
const getGroupWidth = (shape: BadgeRowShape, groupIndex: number): number =>
  ((shape.groupCounts[groupIndex] ?? 1) - 1) * BADGE_PITCH +
  BADGE_ROW.radius * 2 +
  getStatusWordRoom(shape, groupIndex);

/** How far into the row a group starts, in world units from the card's left edge. */
const getGroupOffset = (shape: BadgeRowShape, groupIndex: number): number =>
  shape.groupCounts
    .slice(0, groupIndex)
    .reduce((offset, _, index) => offset + getGroupWidth(shape, index) + BADGE_ROW.groupGap, 0);

/**
 * Where one mark sits, given the shape of the row it belongs to.
 *
 * Takes the row's SHAPE rather than a flat index, because the row is not evenly
 * spaced: the gap widens between groups, which is what makes the grouping legible, and
 * the marks after the status word make room for it. Two callers each deriving the
 * offsets would put the discs and their glyphs in different places.
 */
export const getStatusBadgeCentre = (
  position: Point,
  shape: BadgeRowShape,
  groupIndex: number,
  indexInGroup: number,
): Point => {
  const card = getCardBounds(position);
  const { statusWord } = shape;
  const isAfterTheWord =
    statusWord?.groupIndex === groupIndex && indexInGroup > statusWord.memberIndex;

  return {
    x:
      card.minX +
      BADGE_ROW.radius +
      getGroupOffset(shape, groupIndex) +
      indexInGroup * BADGE_PITCH +
      (isAfterTheWord ? getStatusWordRoom(shape, groupIndex) : 0),
    y: card.minY - (BADGE_ROW.gap + BADGE_ROW.radius),
  };
};

/**
 * Where the status word starts: its left end, on the line through the discs' centres.
 * Undefined when the row has no status mark.
 */
export const getStatusWordPoint = (position: Point, shape: BadgeRowShape): Point | undefined => {
  const { statusWord } = shape;
  if (statusWord === undefined) return undefined;

  const disc = getStatusBadgeCentre(position, shape, statusWord.groupIndex, statusWord.memberIndex);
  return { x: disc.x + BADGE_ROW.radius + STATUS_WORD.gap, y: disc.y };
};

/**
 * A whole GROUP's hit area — what a hover targets and what its tooltip anchors
 * to.
 *
 * The group rather than the mark, which is the point of grouping: three reds are
 * one claim about the node, so pointing at any of them should answer for all
 * three rather than making you hover each in turn.
 */
export const getStatusBadgeGroupBounds = (
  position: Point,
  shape: BadgeRowShape,
  groupIndex: number,
): WorldRect => {
  const first = getStatusBadgeCentre(position, shape, groupIndex, 0);

  return {
    minX: first.x - BADGE_ROW.radius,
    maxX: first.x - BADGE_ROW.radius + getGroupWidth(shape, groupIndex),
    minY: first.y - BADGE_ROW.radius,
    maxY: first.y + BADGE_ROW.radius,
  };
};

/**
 * What a node OCCUPIES: its card, its name above it, its marks below it.
 *
 * **The extent, as against the face.** `getCardBounds` is the thing a box gets drawn around;
 * this is the thing nothing else may be put on top of. Every question about keeping
 * things apart turns out to be about this one — what the pointer treats as the node, how
 * much room a row of cards needs, what a line crossing here would cross, and how far
 * apart two nodes have to sit.
 *
 * Painter and picker deliberately disagree here, one-directionally: the pickable region
 * is never smaller than what was painted. Clicking a name or a warning and having nothing
 * happen would be a wart.
 *
 * **Asymmetric about the position**, which is the thing to know before using it. The
 * crest adds to `maxY` and the badge row to `minY`, and they are not the same size — so a
 * caller that rebuilds this as centre ± height / 2 is wrong by their difference, at the
 * TOP edge, which is exactly where the crest is.
 *
 * It does not reach LEFT. It did, for the replica pill in the margin, and the count is a
 * body row now.
 */
export const getExtentBounds = (position: Point): WorldRect => {
  const card = getCardBounds(position);

  return {
    ...card,
    maxY: card.maxY + CREST_RISE,
    minY: card.minY - (BADGE_ROW.gap + BADGE_ROW.radius * 2),
  };
};

/**
 * The same extent as a SIZE, for the callers that have no position to measure from.
 *
 * Derived from `getExtentBounds` rather than added up a second time, so there is one
 * derivation — the thing that decides where a node goes cannot drift from the thing that
 * decides what it covers.
 */
export const getExtentSize = (): { width: number; height: number } => {
  const bounds = getExtentBounds({ x: 0, y: 0 });

  return { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
};
