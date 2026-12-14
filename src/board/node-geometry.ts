import type { Point, WorldRect } from "./projection";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Where the parts of a node are, on the ground, in world units.
 *
 * One module because the renderer and the hit tests must agree exactly. A
 * painter and a picker with their own idea of where something sits is a bug you
 * chase with a mouse and never reproduce in a test — so neither owns the answer,
 * and both ask here.
 *
 * PORTS are not here. They live in `port-geometry`, because a port is part of the
 * graph rather than part of how a card presents itself: edges terminate on them
 * and `edge-geometry` reads them. Nothing in this file needs to know they exist.
 */

/**
 * How tall a line of label text is, shared with `node-frame`.
 *
 * Here rather than there because the body's rows use the same figure — one text line is
 * one text line whether it is a name above the card or a figure inside it, and two
 * constants that must agree is one constant too many.
 */
export const LABEL_HEIGHT = 18;

export const CARD_SIZE = { width: 192, height: 192 };

/**
 * The kind mark, cresting the card's top edge — the one thing on a node drawn
 * partly outside its own card.
 *
 */
export const CREST = {
  diameter: 58,
  get radius() {
    return this.diameter / 2;
  },
  /**
   * How much of the disc the glyph takes.
   */
  glyphRatio: 0.5,
};

export const getCardBounds = (position: Point): WorldRect => ({
  minX: position.x - CARD_SIZE.width / 2,
  maxX: position.x + CARD_SIZE.width / 2,
  minY: position.y - CARD_SIZE.height / 2,
  maxY: position.y + CARD_SIZE.height / 2,
});

export const containsPoint = (rect: WorldRect, point: Point): boolean =>
  point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY;

export const getRectCentre = (rect: WorldRect): Point => ({
  x: (rect.minX + rect.maxX) / 2,
  y: (rect.minY + rect.maxY) / 2,
});

/**
 * The meter across the FOOT: how much capacity is in use, out of how much there is.
 *
 * Chunky enough to carry its own reading, which is the point of the height. A
 * percentage alone never said what it was a percentage OF; `2.0k / 18k rps` does,
 * and the second figure is `replicas × replicaCapacityRps` — so the meter visibly grows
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

export const getUtilisationBarBounds = (position: Point): WorldRect => {
  const bounds = getCardBounds(position);

  return { ...bounds, maxY: bounds.minY + METER.height };
};

/** Where the meter's own reading sits: centred on it. */
export const getMeterReadingPoint = (position: Point): Point =>
  getRectCentre(getUtilisationBarBounds(position));

/**
 * The filled portion, clamped to the track.
 *
 * A meter cannot show 320% — it runs out of card — so past 100% it is simply full.
 * The reading on it says `58.0k / 18k rps`, which is the same fact stated in a form
 * that has no ceiling, and is the reason the clamp costs nothing here.
 */
export const getUtilisationFillBounds = (position: Point, utilisation: number): WorldRect => {
  const track = getUtilisationBarBounds(position);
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

export const getStackCount = (replicas: number): number =>
  Math.min(Math.max(replicas - 1, 0), STACK.max);

/** How far the stack reaches past the card's right and bottom sides. */
export const getStackDepth = (replicas: number): number => getStackCount(replicas) * STACK.offset;

export const getStackedCardBounds = (position: Point, index: number): WorldRect => {
  const card = getCardBounds(position);
  const shift = STACK.offset * (index + 1);

  return {
    minX: card.minX + shift,
    maxX: card.maxX + shift,
    minY: card.minY - shift,
    maxY: card.maxY - shift,
  };
};

/**
 * The two plates and the count, right-aligned in the FIRST body row.
 *
 * Row zero specifically, and FIXED there rather than following wherever `replicas` lands
 * in the packed list. Not cosmetic: `pickAt` has no solve result, so plates on a row
 * whose index depended on which figures a node currently has would make the hit test
 * need simulation output to locate them — a node's pickable geometry would change as
 * traffic rose. Fixed slot, stable picking.
 *
 * Reading `replicas` first also reads correctly. How many of these there are is nearer
 * to what the node IS than to how it is doing, and it sits directly under the name.
 *
 * ── Six placements, and why each failed ──────────────────────
 *
 * Between its own plates in a control row: buried behind the control that changes it.
 * Leading the label line: correct, but it made the line three things long. On a line of
 * its own: a whole band above the card for one number. Against the card's `maxX`:
 * `PostgreSQL Primary (eu-west-1)` ran straight into it. The card's top-right corner:
 * taken by the status badge, and it overhangs the meter's `shedAbove` tick. A pill in
 * the left margin with the plates stacked beneath: gave the node three left edges — pill,
 * card, name — so the silhouette was ragged, and it crowded the gap between adjacent
 * cards.
 *
 * A row is what it should have been throughout. It is a label and a value like every
 * other row, the only difference being that you can change it.
 *
 * ── The pill, and the plates to its left ─────────────────────
 *
 * The count keeps the rounded PILL it had in the margin. It is the one value on the card
 * you can change, and the pill is what says so — every other row's value is plain text,
 * so a user can tell at a glance which one is a control without hovering to find out.
 *
 * Both plates sit to the LEFT of it, `−` then `+`, so the reading is at the row's own
 * right edge in line with every other value on the card. That alignment is the reason:
 * putting the pill between the plates, or the `+` past it, would take the one editable
 * value out of the column all the others line up in.
 *
 * FIXED width rather than fitted to its text, so `×9` becoming `×10` does not shift the
 * plate beside it. A control that moves when you press it is the one thing this
 * arrangement must not do.
 */
const STEPPER = { plate: 16, plateGap: 3, pillGap: 4, pillWidth: 32, pillHeight: 18 };

export interface StepperLayout {
  minus: WorldRect;
  plus: WorldRect;
  /** The count's pill. Always drawn; the plates are revealed on hover. */
  pill: WorldRect;
  /** Centre of the count, inside the pill. */
  count: Point;
}

/**
 * Whether a card offers the replica stepper. A component with fixed replicas has none the team can
 * step, and an autoscaled node's count is a reading, where the stepper would move a floor the card
 * does not show. The painter and the picker both ask here.
 */
export const offersReplicaStepper = (
  component: ComponentDefinition | undefined,
  isAutoscaled: boolean,
): boolean => component?.fixedReplicas !== true && !isAutoscaled;

export const buildStepperLayout = (position: Point): StepperLayout => {
  const row = buildCardBodyLayout(position).rows[0];
  const right = row?.value.x ?? getCardBounds(position).maxX;
  const y = row?.value.y ?? getRectCentre(getCardBounds(position)).y;
  const half = STEPPER.plate / 2;

  const getStepperPlate = (maxX: number): WorldRect => ({
    minX: maxX - STEPPER.plate,
    maxX,
    minY: y - half,
    maxY: y + half,
  });

  const pill: WorldRect = {
    minX: right - STEPPER.pillWidth,
    maxX: right,
    minY: y - STEPPER.pillHeight / 2,
    maxY: y + STEPPER.pillHeight / 2,
  };
  const plus = getStepperPlate(pill.minX - STEPPER.pillGap);

  return {
    plus,
    minus: getStepperPlate(plus.minX - STEPPER.plateGap),
    pill,
    count: getRectCentre(pill),
  };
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
 * 13px in the board's font: `headroom` (since renamed to the shorter `usage`) was
 * 61.1 units, `queued` is 45.5, `p99` 24.3, and a value like `79.7ms` is 43.5. Two
 * label/value pairs on one 168-unit row came to 156.1 — under twelve units for every
 * gap on the row — so the label ran into its own value. Two attempts at fixing that
 * by moving the divide both failed, because the row was over budget at any divide.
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
 * `CARD_SIZE.height` is `METER.height + BODY.height`, and the throw below is
 * what keeps that true, because nothing else would notice. A sixth row without
 * growing the card pushes the last figure through the floor, and the only symptom is
 * text over the ground.
 */
const BODY = {
  inset: 12,
  padTop: 7,
  padBottom: 5,
  rowHeight: 18,
  /**
   * Four: `replicas` in slot zero, then the three figures an archetype has to show.
   *
   * Five while the status was a row, and the card was 144 to hold it. The status moved to
   * the status badge row — where it was already a mark, so the row was restating a disc
   * eight units below it — and the card came back to 120, which is what it was before any
   * of this. A service fills all four; a client fills two, which is honestly all it has.
   */
  rows: 4,
  /**
   * Held at the top of the body for the icon that crests the card's edge.
   */
  crestClearance: 42,
  /**
   * The name, which is INSIDE the card as of 2026-09-08.
   *
   * **A name has a width budget again**, which is what the move outside the card bought
   * and this gives back: the body is 168 units wide inside its insets, and a name longer
   * than that breaks onto a second line in the same strip — and it is the price of the
   * crest, stated rather than discovered.
   */
  labelHeight: LABEL_HEIGHT,
  /**
   * Air above and below the name, INSIDE the title strip.
   *
   * The strip is the boundary between identity and mechanism now, so the gap that used
   * to sit under the name went inside it: a band whose text touches both its edges reads
   * as a bar with a word wedged in it, and the crest's own dip lands directly on the
   * name's top. Six each side against `padTop`'s seven below the strip, so the two sides
   * of that boundary carry about the same air.
   */
  labelPad: 6,
  /**
   * Between the reading rows. Deliberately TIGHTER than `dividerGap`, so the space around
   * the rule is the widest gap in the body — a divider with the same air either side as the
   * rows have between them reads as one more row rather than as a boundary.
   */
  gap: 2,
  /**
   * Above and below the rule under row zero.
   *
   * Paid for out of the padding and the row gaps rather than by growing the card: the body
   * budget is fixed at `CARD_SIZE.height − METER.height`, and the throw below enforces
   * it.
   */
  dividerGap: 6,
  /** Half the glyph's width. Smaller than the type mark above the card — this one
   * sits beside 13px text rather than a 15px name. */
  glyphRadius: 6,
  /** Between the glyph and the label it belongs to. */
  glyphGap: 6,
  get height() {
    // Row zero, the rule and its two gaps, then the readings — `rows - 2` gaps between
    // them, because the gap that would have followed row zero is the divider's.
    return (
      this.crestClearance +
      this.labelPad * 2 +
      this.labelHeight +
      this.padTop +
      this.rowHeight * this.rows +
      this.dividerGap * 2 +
      this.gap * (this.rows - 2) +
      this.padBottom
    );
  },
};

if (METER.height + BODY.height !== CARD_SIZE.height) {
  throw new Error(
    `A node is ${CARD_SIZE.height.toString()} tall but its parts are ` +
      `${(METER.height + BODY.height).toString()} — the meter and the body must fill the card.`,
  );
}

/**
 * The crest's centre, which is NOT on the card's top edge.
 *
 * It sits 13 units below it, because the dip is what has to be exact: a disc centred on
 * the edge dips a RADIUS in — 29 — where the body reserves 42, and the disc is moved down
 * to fill that reserve. `BODY.crestClearance` is the number the card grew to buy, so the disc
 * is placed to fit it rather than the other way round.
 */
export const getCrestCentre = (position: Point): Point => ({
  x: position.x,
  y: getCardBounds(position).maxY + (CREST.diameter - BODY.crestClearance) - CREST.radius,
});

export const BODY_GLYPH_RADIUS = BODY.glyphRadius;

/** The padding between a card's frame and what is written in it. */
export const BODY_INSET = BODY.inset;

/**
 * The name: CENTRED on the card, under the crest's dip.
 *
 * Below the dip by construction: the crest occupies `crestClearance` measured down from
 * the top edge, and this band starts where that one ends.
 */
export const getLabelPoint = (position: Point): Point => {
  const card = getCardBounds(position);

  return {
    x: getRectCentre(card).x,
    y: card.maxY - (BODY.crestClearance + BODY.labelPad + BODY.labelHeight / 2),
  };
};

/**
 * The title strip: the band the crest rises out of and the name sits in.
 *
 * Full width and flush to the card's top edge, running down past the crest's dip to the
 * bottom of the name. It is what stops the crest reading as a badge laid on a flat face:
 * a disc cresting the BADGE_ROW is one shape leaving another, where a disc on plain fill is two
 * shapes that happen to touch.
 */
export const getCardHeaderBounds = (position: Point): WorldRect => {
  const card = getCardBounds(position);

  return {
    ...card,
    minY: card.maxY - (BODY.crestClearance + BODY.labelPad * 2 + BODY.labelHeight),
  };
};

/** How wide a line of the name may be: the body, inset both sides. */
export const LABEL_WIDTH = CARD_SIZE.width - BODY.inset * 2;

/**
 * The pitch of the name's two lines, which is the strip below the crest's dip divided by two
 * less a unit of air above and below. The strip does not grow for a long name.
 */
export const NAME_LINE_HEIGHT = (BODY.labelPad * 2 + BODY.labelHeight) / 2 - 1;

/**
 * How far the crest reaches above the card's top edge, which is what the drawn extent
 * gains — 16, against the 26 the label stack it replaced was worth.
 */
export const CREST_RISE = CREST.diameter - BODY.crestClearance;

/**
 * Where the crest crosses the card's top edge, as a half-width from the centre.
 *
 * The card's outline stops here and the crest's arc takes over, which is what makes the
 * two read as ONE path rather than as a disc laid on a rectangle. Pythagoras on the
 * offset between the disc's centre and the edge it crosses: the centre sits
 * `radius - crestClearance` above the edge, so the chord is shorter than the diameter
 * and the arc that replaces it is more than a semicircle.
 */
export const getCrestChordHalfWidth = (): number => {
  const above = CREST.radius - BODY.crestClearance;

  return Math.sqrt(CREST.radius * CREST.radius - above * above);
};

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
  /**
   * The rule under row zero, separating the count from the readings.
   *
   * Because that row is different in KIND, not merely first: it is the one value on the
   * card you can change, and everything under the line is something the solver said. The
   * bold label and the pill around the count say the same thing; this draws the boundary
   * they imply.
   *
   * INSET rather than full-bleed. A line running edge to edge reads as a second card edge
   * — the meter at the foot already does that, and two of them would cut the card into
   * three cards. Inset to the body's own margin, it reads as a rule between rows.
   */
  divider: { y: number; minX: number; maxX: number };
}

export const buildCardBodyLayout = (position: Point): CardBodyLayout => {
  const card = getCardBounds(position);
  const glyphX = card.minX + BODY.inset + BODY.glyphRadius;
  const labelX = glyphX + BODY.glyphRadius + BODY.glyphGap;
  const valueX = card.maxX - BODY.inset;

  // Downward from the card's own head, because the meter is at the foot now. Every y
  // falls as its index rises, and `padBottom` is what clears the bar below.
  const firstY =
    card.maxY -
    (BODY.crestClearance + BODY.labelPad * 2 + BODY.labelHeight + BODY.padTop + BODY.rowHeight / 2);

  const rows = Array.from({ length: BODY.rows }, (_, index) => {
    // Row zero sits above the rule; everything after it is pushed down by the two gaps
    // around the rule, then spaced by the tighter row gap.
    const y =
      index === 0
        ? firstY
        : firstY - BODY.rowHeight - BODY.dividerGap * 2 - (index - 1) * (BODY.rowHeight + BODY.gap);

    return { glyph: { x: glyphX, y }, label: { x: labelX, y }, value: { x: valueX, y } };
  });

  return {
    rows,
    // Centred in the gap rather than hung off either row, so it stays put if `rowHeight`
    // and `gap` are ever traded against each other.
    divider: {
      y: firstY - BODY.rowHeight / 2 - BODY.dividerGap,
      minX: card.minX + BODY.inset,
      maxX: card.maxX - BODY.inset,
    },
  };
};

/** The band one body row occupies, across the card between its insets. */
export const getBodyRowBounds = (position: Point, index: number): WorldRect | undefined => {
  const row = buildCardBodyLayout(position).rows[index];
  if (!row) return undefined;

  const card = getCardBounds(position);
  return {
    minX: card.minX + BODY.inset,
    maxX: card.maxX - BODY.inset,
    minY: row.label.y - BODY.rowHeight / 2,
    maxY: row.label.y + BODY.rowHeight / 2,
  };
};
