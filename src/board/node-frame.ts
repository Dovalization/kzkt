import { CREST_RISE, getCardBounds } from "./node-geometry";

import type { Point, WorldRect } from "./projection";
import type { EdgeSide } from "kzkt/design/design";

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
 * The status badge: the one mark that says something is wrong here.
 */
const BADGE_ROW = {
  radius: 10,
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
 * The footer: the band under the card that holds the badge row.
 *
 * The card grows down over it only while it carries a badge, so a card with none is
 * drawn exactly as it is placed. The band is in the extent whether it is open or not,
 * which is what keeps routes, labels, layout and clearance still as traffic changes.
 */
const FOOTER = { height: 24, inset: 8 };

/** How far the drawn bottom sits below the card's own, for a footer from 0 (shut) to 1 (open). */
export const getFooterDrop = (opening: number): number => opening * FOOTER.height;

/**
 * How far a node's bottom port and its bottom-side edge ends sit below the card: the whole
 * footer while it is open, hold included, and nothing while it is shut. The pointer and the
 * painter both read this one answer. Only the outline eases.
 */
export const getOpenFooterDrop = (
  openFooterNodeIds: ReadonlySet<string> | undefined,
  nodeId: string,
): number => getFooterDrop(openFooterNodeIds?.has(nodeId) === true ? 1 : 0);

/** The card as drawn: its own bounds, with the bottom lowered over the footer. */
export const getDrawnCardBounds = (position: Point, footerDrop: number): WorldRect => {
  const card = getCardBounds(position);

  return { ...card, minY: card.minY - footerDrop };
};

/** The band below a card that its footer fills when open. */
export const getFooterBounds = (position: Point): WorldRect => {
  const card = getCardBounds(position);

  return { ...card, minY: card.minY - FOOTER.height, maxY: card.minY };
};

/** A port where it is drawn: one on the bottom side meets the card where its footer has grown to. */
export const toDrawnPort = <Port extends { side: EdgeSide; point: Point }>(
  port: Port,
  footerDrop: number,
): Port =>
  port.side === "bottom" && footerDrop > 0
    ? { ...port, point: { x: port.point.x, y: port.point.y - footerDrop } }
    : port;

/**
 * The status badge row: a row of badges under the card, GROUPED by how bad they are.
 *
 * Left to right from the card's own left edge, so the row grows rightward into empty
 * board and a node with one mark starts at the same x as a node with four.
 */
const BADGE_PITCH = BADGE_ROW.radius * 2 + BADGE_ROW.spacing;

/**
 * How wide one group actually is.
 *
 * Written out rather than `size * BADGE_PITCH`: a single disc is `2r` across, not one
 * step, and the shorthand slid the next group on top of this one while the discs overlapped.
 */
const getGroupWidth = (badgeGroupCounts: readonly number[], groupIndex: number): number =>
  ((badgeGroupCounts[groupIndex] ?? 1) - 1) * BADGE_PITCH + BADGE_ROW.radius * 2;

/** How far into the row a group starts, in world units from the card's left edge. */
const getGroupOffset = (badgeGroupCounts: readonly number[], groupIndex: number): number =>
  badgeGroupCounts
    .slice(0, groupIndex)
    .reduce(
      (offset, _, index) => offset + getGroupWidth(badgeGroupCounts, index) + BADGE_ROW.groupGap,
      0,
    );

/**
 * Where one mark sits, given the shape of the row it belongs to.
 *
 * Takes the size of every group rather than a flat index, because the row is not evenly
 * spaced: the gap widens between groups, which is what makes the grouping legible. Two
 * callers each deriving the offsets would put the discs and their glyphs in different places.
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
      FOOTER.inset +
      BADGE_ROW.radius +
      getGroupOffset(badgeGroupCounts, groupIndex) +
      indexInGroup * BADGE_PITCH,
    y: card.minY - FOOTER.height / 2,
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

  return {
    minX: first.x - BADGE_ROW.radius,
    maxX: first.x - BADGE_ROW.radius + getGroupWidth(badgeGroupCounts, groupIndex),
    minY: first.y - BADGE_ROW.radius,
    maxY: first.y + BADGE_ROW.radius,
  };
};

/**
 * What a node OCCUPIES: its card, the crest above it, and its footer below it.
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
 * crest adds to `maxY` and the footer to `minY`, and they are not the same size — so a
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
    minY: card.minY - FOOTER.height,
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
