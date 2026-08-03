import type { Point } from "./projection";

/**
 * Where the parts of a node are, on the ground, in world units.
 *
 * One module because the renderer and the hit tests must agree exactly. A
 * painter and a picker with their own idea of where something sits is a bug you
 * chase with a mouse and never reproduce in a test — so neither owns the answer,
 * and both ask here.
 *
 * ── The card ─────────────────────────────────────────────────
 *
 * ```
 *  +77  (×6) ⬢  App Server                          identity, ABOVE
 *            ↑ flush with minX; the count hangs in the margin
 *  +60      ┌──────────────────────────────────┐┐┐  maxY, ×N deep
 *  +50  [+] │▓▓▓▓▓░░░  27k / 18k rps  ░░┊░░░░░░│││  the meter
 *  +30  [−] │ ⚠ saturated                      │││  status, when worth saying
 *   +9      │ ◠ headroom                  ×0.7 │││  ↑ four rows, packed
 *  -12      │ ⏱ p99                     343ms  │││
 *  -33      │ ↳ waiting                 127ms  │││
 *  -60      └──────────────────────────────────┘┘┘  minY
 *  -76      ⚠                                      consequences, BELOW
 * ```
 *
 * Identity above, mechanism inside, consequences below — which is what settled
 * where the warning goes after two wrong answers.
 *
 * ── There is no closed state ─────────────────────────────────
 *
 * The card was a 72-unit strip that grew to hold this body when you pressed a
 * chevron. Moving the count and its stepper into the margin emptied the row the
 * chevron sat in, and a card whose lower third exists to hold one glyph is a card
 * asking what the glyph is for.
 *
 * The answer was nothing: the body is six figures on a face that has room for them.
 * Hiding it bought back 48 units of board and charged a click per node for the
 * numbers you opened the tool to read. So the full card is the only card, and what
 * went with the toggle is worth listing because it is most of a subsystem — an
 * eased `openness` per node, a wall-clock tween that re-armed the render loop, an
 * `expanded` set in the interaction store, a `toggle` hit kind, a chevron glyph
 * pool, an alpha ramp so the body did not show outside a card still growing, and a
 * deliberate painter/picker disagreement during the ~200ms of a growth.
 *
 * Every geometry function here took a `scale` for that animation. None do now.
 *
 * PORTS are not here. They live in `port-geometry`, because a port is part of the
 * graph rather than part of how a card presents itself: edges terminate on them
 * and `edge-geometry` reads them. Nothing in this file needs to know they exist.
 *
 * ── Why the label is outside ─────────────────────────────────
 *
 * Because it was eating the row. The name held 93 of 192 units, which is why the
 * stepper could not be permanent — `[−] ×6 [+]` needs 82 and there were 40 going.
 * So scaling a service meant opening a card first, and this file had already
 * argued why that is wrong: replicas are "the one thing you reach for repeatedly
 * while reading a graph". That reversal was noted rather than justified.
 *
 * Moving the label out settled both, and the stepper went with it — the whole
 * control cluster is in the margin now, so scaling is one click and no part of the
 * card is spent on it. A name has no width budget at all any more either: it can
 * overrun the card and nothing breaks, which DELETED the measure-and-ellipsise
 * machinery rather than tuning it.
 *
 * ── Replicas say themselves twice ────────────────────────────
 *
 * A pill in the left margin, and the stack of edges behind the card. The number is
 * exact; the stack is what you read across a whole board without focusing on any
 * one node. The plates that change it sit directly under the pill, so the reading
 * and its controls are one column.
 *
 * A third reading was tried and removed: the meter divided into one cell per
 * replica. It worked and cost too much — see `METER` for what it broke.
 */

/** Four minor grid cells wide, two and a half tall. */
export const NODE_FOOTPRINT = { width: 192, height: 120 };

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const nodeBounds = (position: Point): WorldRect => ({
  minX: position.x - NODE_FOOTPRINT.width / 2,
  maxX: position.x + NODE_FOOTPRINT.width / 2,
  minY: position.y - NODE_FOOTPRINT.height / 2,
  maxY: position.y + NODE_FOOTPRINT.height / 2,
});

export const containsPoint = (rect: WorldRect, point: Point): boolean =>
  point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY;

export const rectCentre = (rect: WorldRect): Point => ({
  x: (rect.minX + rect.maxX) / 2,
  y: (rect.minY + rect.maxY) / 2,
});

/**
 * The meter across the TOP: how much capacity is in use, out of how much there is.
 *
 * Directly under the label, so the card reads name, then load, then the figures
 * behind the load — a summary above the detail that explains it. It is the one
 * reading you take at a glance across a whole board, so it gets the band your eye
 * lands on rather than a line inside the body.
 *
 * Chunky enough to carry its own reading, which is the point of the height. A
 * percentage alone never said what it was a percentage OF; `2.0k / 18k rps` does,
 * and the second figure is `replicas × rpsPerReplica` — so the meter visibly grows
 * when you press `+` rather than the fill merely shrinking.
 *
 * ── Not segmented, and not framed ────────────────────────────
 *
 * Both were built and both came out. The battery layout — a frame in the border
 * colour with one cell punched per replica — tied the meter to the replica count
 * and looked like an instrument, and it lost on clutter: a chunky bar carrying its
 * own reading is already busy, and dividers plus a frame plus text plus a
 * `shedAbove` tick is four things competing in twenty units of height.
 *
 * What is kept from that round is what earned its place: the HEIGHT, so the
 * reading fits on the bar, and the READING itself. Replicas still say themselves
 * twice — the count and the stack behind the card — which is enough.
 *
 * Recorded rather than deleted because the failure modes are worth not
 * rediscovering. Dividers stroked over a continuous bar cannot work at all: a
 * divider has to contrast with the dark track AND the bright fill at once and no
 * single colour does both. Cells with gaps do work, and a stroked frame around
 * them does not — the stroke needs an inset, and the inset plus the cells' own gap
 * leaves a band of the card's dark fill between outline and ground, which reads as
 * a gap in the frame rather than as the frame.
 */
const METER = { height: 20 };

export const utilisationBarBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);

  return { ...bounds, minY: bounds.maxY - METER.height };
};

/** Where the meter's own reading sits: centred on it. */
export const meterReadingAnchor = (position: Point): Point =>
  rectCentre(utilisationBarBounds(position));

/**
 * The filled portion, clamped to the track.
 *
 * A meter cannot show 320% — it runs out of card — so past 100% it is simply full.
 * The reading on it says `58.0k / 18k rps`, which is the same fact stated in a form
 * that has no ceiling, and is the reason the clamp costs nothing here.
 */
export const utilisationFillBounds = (position: Point, utilisation: number): WorldRect => {
  const track = utilisationBarBounds(position);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The stack of edges behind the card: one per replica beyond the first.
 *
 * Offset right and DOWN rather than up, because up is where the label is. Right
 * hides behind the out-port's own disc, which is what makes it read as depth
 * rather than as a misprint.
 *
 * Capped, because the stack is a glance and not the source of truth — the count
 * beside it is exact. Past the cap it stops growing rather than turning into a
 * smear, on the same principle that stops the meter drawing dividers.
 */
const STACK = { offset: 4, max: 3 };

export const stackDepth = (replicas: number): number =>
  Math.min(Math.max(replicas - 1, 0), STACK.max);

export const stackedCardBounds = (position: Point, index: number): WorldRect => {
  const card = nodeBounds(position);
  const shift = STACK.offset * (index + 1);

  return {
    minX: card.minX + shift,
    maxX: card.maxX + shift,
    minY: card.minY - shift,
    maxY: card.maxY - shift,
  };
};

/**
 * The label line, above the card: the replica badge, the type mark, the name.
 *
 * Left-aligned with the card's own edge, so a column of nodes reads as a column
 * of labels rather than as text floating at three different indents.
 *
 * The COUNT hangs in the LEFT MARGIN, outside the card, in a pill. The mark and
 * the name stay flush with `minX`, so the label column still lines up with the card
 * and the count sits clear of it.
 *
 * That placement is what lets a name be any length. The constraint is simple —
 * whatever sits last on the line gets the slack, and the name is the only thing
 * that needs it — and the pill held the far end for a revision, which bounded the
 * name whether or not anything measured it. `PostgreSQL Primary (eu-west-1)` ran
 * straight into it. Now there is nothing to the right of the name to collide with,
 * and no measure-and-ellipsise pass has to exist.
 *
 * Four positions were tried before this one, and each failed for a reason worth
 * keeping. Between its own plates inside the card: buried behind the control that
 * changes it. Leading the label line: correct, but it made the line three things
 * long. On a line of its own: a third band above the card for one number. Against
 * `maxX`: the clipping above.
 *
 * NOT the card's top-right corner, which is where it was asked for and cannot go.
 * That corner belongs to the status badge, and sharing it would lose the count
 * exactly when it matters most — a saturated node is the one you are about to
 * scale. The corner also overhangs the METER now, so a pill straddling it would
 * hide the `shedAbove` tick at 95%.
 *
 * The pill is a FIXED width rather than fitted to its text, so `×9` becoming `×10`
 * does not shift its own left edge. A badge that changes size when you press `+`
 * draws the eye to the wrong thing.
 */
const LABEL = { gap: 8, height: 18, badgeWidth: 32, badgeGap: 7, iconGap: 6 };

export const TYPE_ICON_RADIUS = 9;

/** How far the label reaches above the card. */
const LABEL_STACK_HEIGHT = LABEL.gap + LABEL.height;

const labelCentreY = (position: Point): number =>
  nodeBounds(position).maxY + (LABEL.gap + LABEL.height / 2);

export const replicaBadgeBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);
  const height = LABEL.height;
  const centreY = labelCentreY(position);
  const right = bounds.minX - LABEL.badgeGap;

  return {
    minX: right - LABEL.badgeWidth,
    maxX: right,
    minY: centreY - height / 2,
    maxY: centreY + height / 2,
  };
};

/** Centred in the badge. */
export const replicaAnchor = (position: Point): Point => rectCentre(replicaBadgeBounds(position));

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
 * It also has the whole width down here rather than a corner. Nothing else uses
 * that yet, and two things want to: `breakerOpen`, which has no representation on
 * any surface, and a node's rule findings, which have never reached the board at
 * all. A band that can hold a row of marks is why this is worth the move.
 *
 * The band is the full width of the card rather than a corner, which is what makes
 * it a place a second mark can go.
 */
const STATUS_BADGE = { radius: 9, gap: 7 };

export const STATUS_BADGE_RADIUS = STATUS_BADGE.radius;

export const statusBadgeCentre = (position: Point): Point => {
  const card = nodeBounds(position);

  return {
    x: card.minX + STATUS_BADGE.radius,
    y: card.minY - (STATUS_BADGE.gap + STATUS_BADGE.radius),
  };
};

/**
 * What the pointer treats as the node, which includes its label.
 *
 * The label is drawn outside the card and still belongs to it — clicking a name
 * and having nothing happen would be a wart. So picking uses this and drawing
 * uses `cardBounds`. It is the one place in this module where the painter and the
 * picker deliberately disagree, and the disagreement is one-directional: the
 * pickable region is never smaller than what was painted.
 */
export const nodeHitBounds = (position: Point): WorldRect => {
  const card = nodeBounds(position);

  return {
    ...card,
    maxY: card.maxY + LABEL_STACK_HEIGHT,
    minY: card.minY - (STATUS_BADGE.gap + STATUS_BADGE.radius * 2),
    // Left, for the replica pill in the margin. Clicking a count and having
    // nothing happen would be the same wart as clicking a name.
    minX: card.minX - (LABEL.badgeGap + LABEL.badgeWidth),
  };
};

/**
 * The two plates, stacked under the count in the left margin.
 *
 * They have followed the count out of the card, which is the arrangement the count
 * has been circling all along: the reading and the two things that change it in one
 * column, none of it inside the card. What is left in the control row is the
 * chevron.
 *
 * `+` ABOVE `−`, the way a number input's spinner arrows go. Up is more.
 *
 * Smaller than they were — 28 units was sized for a horizontal pair on a 192-unit
 * row, where the constraint was hitting them without aiming. Stacked in a margin
 * the constraint is different: they have to read as a pair belonging to the pill
 * above them, and a 28-unit square under a 32-unit pill reads as a third badge.
 *
 * Centred on the pill's own axis, so the column has one centre line rather than
 * three left edges.
 */
const STEPPER = { plate: 18, gap: 3, belowBadge: 5 };

export interface StepperLayout {
  minus: WorldRect;
  plus: WorldRect;
}

export const stepperLayout = (position: Point): StepperLayout => {
  const badge = replicaBadgeBounds(position);
  const plate = STEPPER.plate;
  const centreX = rectCentre(badge).x;
  const top = badge.minY - STEPPER.belowBadge;

  const at = (maxY: number): WorldRect => ({
    minX: centreX - plate / 2,
    maxX: centreX + plate / 2,
    minY: maxY - plate,
    maxY,
  });

  return { plus: at(top), minus: at(top - plate - STEPPER.gap) };
};

/**
 * The body: one figure per row, in a single column.
 *
 * A glyph, a label, and a value right-aligned against the card's inner edge. Three
 * columns rather than two, and the third is what pays for the first: a mark is about
 * twelve units where the word it sits beside runs to sixty.
 *
 * ── Why one column ───────────────────────────────────────────
 *
 * Because two never fitted, and the widths say so rather than the eye. Measured at
 * 13px in the board's font: `headroom` is 61.1 units, `queued` 45.5, `p99` 24.3, and
 * a value like `79.7ms` is 43.5. Two label/value pairs on one 168-unit row came to
 * 156.1 — under twelve units for every gap on the row — so the label ran into its own
 * value. Two attempts at fixing that by moving the divide both failed, because the
 * row was over budget at any divide.
 *
 * One column gives every figure the whole width, so no label can collide with
 * anything, ever, and the constraint stops being a constraint. It also right-aligns
 * every value into one column, which makes the figures comparable DOWN a card and
 * ACROSS cards — the property the meter has for being full-bleed.
 *
 * The cost is a row per figure, which is what the card grew for: 120 to 144.
 *
 * ── Why the glyph column ─────────────────────────────────────
 *
 * Not to replace the labels. Glyphs alone would fit three figures to a row and were
 * declined for a specific reason: the board is a Pixi canvas with no tooltip layer —
 * the HTML overlay that could have carried one was removed for re-rendering N
 * subtrees per `pointermove` — so an unlabelled mark here is a rebus with nothing to
 * ask. The glyph is there to make a card scannable WITHOUT reading it, and the word
 * is there so it can be read.
 *
 * ── The height check ─────────────────────────────────────────
 *
 * `NODE_FOOTPRINT.height` is `METER.height + BODY.height`, and the throw below is
 * what keeps that true, because nothing else would notice. A sixth row without
 * growing the card pushes the last figure through the floor, and the only symptom is
 * text over the ground.
 */
const BODY = {
  inset: 12,
  padTop: 10,
  padBottom: 9,
  rowHeight: 18,
  /**
   * Four, and `node-labels` packs whatever a node has into them.
   *
   * Five was tried and the card went to 144 to hold them. It looked broken: with the
   * fault rows quiet and the status row absent on a healthy node, a client used ONE of
   * five and had 120 units of empty card under it. Sizing a card for its worst case
   * means every card carries the worst case's dimensions all the time.
   *
   * Four fits status plus three figures, or four figures on a healthy node, and puts
   * the card back at 120 — which is what it was before any of this. The archetype sets
   * are trimmed to match rather than the cap being an arbitrary truncation: three
   * figures is what a service, a store and a cache each have to say.
   */
  rows: 4,
  gap: 3,
  /** Half the glyph's width. Smaller than the type mark above the card — this one
   * sits beside 13px text rather than a 15px name. */
  glyphRadius: 6,
  /** Between the glyph and the label it belongs to. */
  glyphGap: 6,
  get height() {
    return this.padTop + this.rowHeight * this.rows + this.gap * (this.rows - 1) + this.padBottom;
  },
};

if (METER.height + BODY.height !== NODE_FOOTPRINT.height) {
  throw new Error(
    `A node is ${NODE_FOOTPRINT.height.toString()} tall but its parts are ` +
      `${(METER.height + BODY.height).toString()} — the meter and the body must fill the card.`,
  );
}

export const BODY_GLYPH_RADIUS = BODY.glyphRadius;

/** One row of the body: a mark, a word, and a figure. */
export interface BodyRow {
  /** Centre of the glyph, which is drawn rather than typeset. */
  glyph: Point;
  /** Left-anchored, clear of the glyph. */
  label: Point;
  /** Right-anchored against the inner edge, so values line up on their last digit. */
  value: Point;
}

export interface CardBodyLayout {
  rows: BodyRow[];
}

export const cardBodyLayout = (position: Point): CardBodyLayout => {
  const card = nodeBounds(position);
  const glyphX = card.minX + BODY.inset + BODY.glyphRadius;
  const labelX = glyphX + BODY.glyphRadius + BODY.glyphGap;
  const valueX = card.maxX - BODY.inset;

  // Downward from the METER's foot rather than the card's, so the first row clears
  // the bar above it and every y falls as its index rises.
  const firstY = utilisationBarBounds(position).minY - (BODY.padTop + BODY.rowHeight / 2);

  return {
    rows: Array.from({ length: BODY.rows }, (_, index) => {
      const y = firstY - index * (BODY.rowHeight + BODY.gap);

      return { glyph: { x: glyphX, y }, label: { x: labelX, y }, value: { x: valueX, y } };
    }),
  };
};
