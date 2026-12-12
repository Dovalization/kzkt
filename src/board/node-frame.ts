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
 * _(2026-09-08)_. The crest is a 58-unit disc centred on the card's top edge, rising 34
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
   * Between two discs' edges INSIDE a group, and negative: they overlap.
   *
   * Overlapping makes the run one object — stacked coins rather than a queue —
   * which is what the group is: three reds are one claim about the node, and
   * the hover answers for all of them at once.
   *
   * The overlap is legible rather than muddy because every disc is stroked in the
   * FIELD colour, so each one cuts a clean edge out of the one behind it. Drawn
   * right to left, so the LEFTMOST sits on top and the run fans out away from the
   * mark that leads it — `graph-layer` says why that direction.
   *
   * Radius went from 9 to 11 and this from -5 to -4 together — real icons
   * (`ArrowBigDownDash`, `FlagTriangleRight`) need more room than a bare mark did, and
   * tightening the overlap alone hits `STATUS_BADGE_GLYPH_RATIO`'s 0.55 cap without buying
   * anything further. Past about -6 here the icon starts spilling onto the
   * neighbouring disc — see the ratio's own derivation just below.
   */
  overlap: -4,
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
 * How much of a disc its glyph takes up, DERIVED from how far the discs overlap.
 *
 * Two numbers in two files could each look reasonable and together produce a
 * smear, which is exactly what happened: the overlap tightened, the ratio stayed
 * where it was, and every glyph began spilling over the disc to its right.
 *
 * `radius + overlap` is the exposed width of a covered disc measured from its
 * centre — the leftmost mark is drawn last, so each one is eaten into from the
 * left by the overlap. Capped at 0.55 so a row with no overlap at all does not
 * grow a glyph bigger than the mark it sits in.
 */
export const STATUS_BADGE_GLYPH_RATIO = Math.min(
  0.55,
  (BADGE_ROW.radius + BADGE_ROW.overlap) / BADGE_ROW.radius,
);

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
const BADGE_PITCH = BADGE_ROW.radius * 2 + BADGE_ROW.overlap;

/**
 * How wide a run of `size` discs actually is.
 *
 * Written out rather than `size * BADGE_PITCH`, which was close enough while the
 * step exceeded a diameter and became wrong the moment the discs overlapped: a
 * single disc is `2r` across, not one step, and with a negative spacing the
 * shorthand under-measures every group and slid the next one on top of it.
 */
const getGroupWidth = (size: number): number => (size - 1) * BADGE_PITCH + BADGE_ROW.radius * 2;

/** How far into the row a group starts, in world units from the card's left edge. */
const getGroupOffset = (badgeGroupCounts: readonly number[], groupIndex: number): number =>
  badgeGroupCounts
    .slice(0, groupIndex)
    .reduce((offset, size) => offset + getGroupWidth(size) + BADGE_ROW.groupGap, 0);

/**
 * Where one mark sits, given the shape of the row it belongs to.
 *
 * Takes the GROUP SIZES rather than a flat index, because the row is no longer
 * evenly spaced — marks close up inside a group and the gap widens between them,
 * which is the whole of what makes the grouping legible. A flat index cannot
 * express that, and two callers each deriving the offsets would put the discs
 * and their glyphs in different places.
 */
export const getStatusBadgeCentre = (
  position: Point,
  badgeGroupCounts: readonly number[],
  groupIndex: number,
  indexInGroup: number,
): Point => {
  const card = getCardBounds(position);

  return {
    x:
      card.minX +
      BADGE_ROW.radius +
      getGroupOffset(badgeGroupCounts, groupIndex) +
      indexInGroup * BADGE_PITCH,
    y: card.minY - (BADGE_ROW.gap + BADGE_ROW.radius),
  };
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
  badgeGroupCounts: readonly number[],
  groupIndex: number,
): WorldRect => {
  const first = getStatusBadgeCentre(position, badgeGroupCounts, groupIndex, 0);
  const size = badgeGroupCounts[groupIndex] ?? 1;

  return {
    minX: first.x - BADGE_ROW.radius,
    maxX: first.x + BADGE_ROW.radius + (size - 1) * BADGE_PITCH,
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
