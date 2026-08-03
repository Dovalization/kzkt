import type { Point } from "./projection";
import type { ComponentDef } from "./schema";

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
 *  +53  ⬢  App Server                            ⚠  (×6)   OUTSIDE the card
 *  +36  ┌────────────────────────────────────────────┐┐┐  maxY, ×N deep
 *  +16  │▓▓▓▓▓▓▓▓▓░░░░  2.0k / 18k rps  ░░░░░░┊░░░░░░│││  the meter
 *  -10  │  [−][+]                                ⌄   │││
 *  -36  └────────────────────────────────────────────┘┘┘  minY
 * ```
 *
 * ── Why the label is outside ─────────────────────────────────
 *
 * Because it was eating the row. The name held 93 of 192 units, which is why the
 * stepper could not be permanent — `[−] ×6 [+]` needs 82 and there were 40 going.
 * So scaling a service meant opening a card first, and this file had already
 * argued why that is wrong: replicas are "the one thing you reach for repeatedly
 * while reading a graph". That reversal was noted rather than justified.
 *
 * Moving the label out settles both. The row has the full width for controls, so
 * the stepper is permanent with plates big enough to hit without aiming, and
 * scaling is one click again. And a name has no width budget at all any more — it
 * can overrun the card and nothing breaks, which DELETED the measure-and-
 * ellipsise machinery rather than tuning it.
 *
 * ── Replicas say themselves twice ────────────────────────────
 *
 * A pill at the far end of the label line, and the stack of edges behind the card.
 * The number is exact; the stack is what you read across a whole board without
 * focusing on any one node. The plates that change it stay down in the control
 * row, so the reading and the control are two bands apart — which is the right
 * split, because you scan the one far more often than you press the other.
 *
 * A third reading was tried and removed: the meter divided into one cell per
 * replica. It worked and cost too much — see `METER` for what it broke.
 */

/** Four minor grid cells wide; the height is one and a half of them. */
export const NODE_FOOTPRINT = { width: 192, height: 72 };

/**
 * How much bigger an open card is, and why this is a SCALE rather than an outset.
 *
 * It began as three units of outset — enough to say "this one is open" without
 * moving anything. A quarter is a different thing: at 192 wide it pushes each
 * edge out 24 units, far enough that a port left behind on the old edge would sit
 * visibly inside the card with its edge stopping short of it.
 *
 * So everything scales about the node's own centre, ports included, and the edges
 * follow — which is the right reading anyway: an opening card pulls its
 * connections with it rather than growing out from under them.
 */
const OPEN_SCALE = 0.25;

export const cardScale = (open: number): number => 1 + Math.min(1, Math.max(0, open)) * OPEN_SCALE;

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const nodeBounds = (position: Point, scale = 1): WorldRect => ({
  minX: position.x - (NODE_FOOTPRINT.width * scale) / 2,
  maxX: position.x + (NODE_FOOTPRINT.width * scale) / 2,
  minY: position.y - (NODE_FOOTPRINT.height * scale) / 2,
  maxY: position.y + (NODE_FOOTPRINT.height * scale) / 2,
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
 * Directly under the label, so the card reads name, then load, then the control
 * that changes it — the state you are reacting to sits above the thing you reach
 * for, which is the order you actually use them in. It also puts the meter's foot
 * against the control row rather than against the card's edge, so when a card
 * opens the row divides the meter from the body instead of the meter doing it.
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

export const utilisationBarBounds = (position: Point, scale = 1): WorldRect => {
  const bounds = nodeBounds(position, scale);

  return { ...bounds, minY: bounds.maxY - METER.height * scale };
};

/** Where the meter's own reading sits: centred on it. */
export const meterReadingAnchor = (position: Point, scale = 1): Point =>
  rectCentre(utilisationBarBounds(position, scale));

/**
 * The filled portion, clamped to the track.
 *
 * A meter cannot show 320% — it runs out of card — so past 100% it is simply full.
 * The reading on it says `58.0k / 18k rps`, which is the same fact stated in a form
 * that has no ceiling, and is the reason the clamp costs nothing here.
 */
export const utilisationFillBounds = (
  position: Point,
  utilisation: number,
  scale = 1,
): WorldRect => {
  const track = utilisationBarBounds(position, scale);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The card, which is the strip plus however much of its body is open.
 *
 * Grows DOWNWARD, and it keeps `maxY`, so the label above does not shift when a
 * card opens. `open` is a fraction rather than a boolean because it is what the
 * renderer eases; picking uses the TARGET, so for the ~200ms of a growth the hit
 * area is ahead of the paint. That is a real inconsistency and a benign one — the
 * region it covers is empty board just below a card.
 */
export const cardBounds = (position: Point, open = 0): WorldRect => {
  const fraction = Math.min(1, Math.max(0, open));
  const scale = cardScale(fraction);
  const strip = nodeBounds(position, scale);

  return { ...strip, minY: strip.minY - fraction * BODY.height * scale };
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

export const stackedCardBounds = (position: Point, open: number, index: number): WorldRect => {
  const card = cardBounds(position, open);
  const shift = STACK.offset * (index + 1) * cardScale(open);

  return {
    minX: card.minX + shift,
    maxX: card.maxX + shift,
    minY: card.minY - shift,
    maxY: card.maxY - shift,
  };
};

/**
 * The control row: the stepper, and the chevron at the far end.
 *
 * Centred in what the meter leaves. The stepper is left-aligned as a group rather
 * than centred, because the chevron holds the other end and a control cluster
 * reads better against an edge than floating in the middle.
 */
const ROW = {
  /** Between the type mark's edge and the first letter of the name. */
  nameGap: 6,
  inset: 14,
  /** Big enough to hit without aiming, which 20 was not. */
  plate: 28,
  /** Between a plate and the count between them. */
  plateGap: 8,
  /** Clear of the failing badge, which overhangs this corner. */
  controlInset: 24,
};

const rowCentreY = (position: Point, scale = 1): number => {
  const bounds = nodeBounds(position, scale);

  // Centred in what the meter leaves, which is now the LOWER band — the meter sits
  // under the label and the controls under the meter.
  return (bounds.minY + bounds.maxY - METER.height * scale) / 2;
};

/**
 * The label line, above the card: the replica badge, the type mark, the name.
 *
 * Left-aligned with the card's own edge, so a column of nodes reads as a column
 * of labels rather than as text floating at three different indents.
 *
 * The COUNT holds the other end of that line, in a pill against `maxX`. It has
 * been three places: between its own plates in the control row, where it was
 * buried behind the control that changes it; leading the label line, which fixed
 * that and made the line three things long; and on a line of its own, which was
 * a third band above a 72-unit card for one number.
 *
 * Here it balances the line — mark and name at one end, count at the other — and
 * the stack above the card is one band again.
 *
 * NOT the card's top-right corner, which is where it was asked for and where it
 * cannot go, for two reasons. That corner belongs to the status badge, and sharing
 * would lose the count exactly when it matters most: a saturated node is the one
 * you are about to scale. And the corner overhangs the METER now — when the badge
 * was invented there was a header row there — so a 34-unit pill straddling it
 * would cover from about 85% of the track rightward and hide the `shedAbove` tick,
 * which sits at 95% on most components.
 *
 * The pill is a FIXED width rather than fitted to its text, so `×9` becoming `×10`
 * does not shift its own left edge. A badge that changes size when you press `+`
 * draws the eye to the wrong thing.
 */
const LABEL = { gap: 8, height: 18, badgeWidth: 34, iconGap: 6 };

export const TYPE_ICON_RADIUS = 9;

/** How far the label reaches above the card. */
const LABEL_STACK_HEIGHT = LABEL.gap + LABEL.height;

const labelCentreY = (position: Point, scale = 1): number =>
  nodeBounds(position, scale).maxY + (LABEL.gap + LABEL.height / 2) * scale;

export const replicaBadgeBounds = (position: Point, scale = 1): WorldRect => {
  const bounds = nodeBounds(position, scale);
  const height = LABEL.height * scale;
  const centreY = labelCentreY(position, scale);

  return {
    minX: bounds.maxX - LABEL.badgeWidth * scale,
    maxX: bounds.maxX,
    minY: centreY - height / 2,
    maxY: centreY + height / 2,
  };
};

/** Centred in the badge. */
export const replicaAnchor = (position: Point, scale = 1): Point =>
  rectCentre(replicaBadgeBounds(position, scale));

export const typeIconCentre = (position: Point, scale = 1): Point => ({
  x: nodeBounds(position, scale).minX + TYPE_ICON_RADIUS * scale,
  y: labelCentreY(position, scale),
});

/** Left-anchored, starting where the mark ends. */
export const nameAnchor = (position: Point, scale = 1): Point => ({
  x: typeIconCentre(position, scale).x + (TYPE_ICON_RADIUS + LABEL.iconGap) * scale,
  y: labelCentreY(position, scale),
});

/**
 * The status badge: the one mark that says something is wrong here.
 *
 * ── Why it still exists ──────────────────────────────────────
 *
 * Because it is the only NON-COLOUR status channel a closed card has. Everything
 * else carrying status is either a hue — the card's outline — or hidden until the
 * card is open, where the body writes it out in words. Drop the glyph and "fine"
 * against "on fire" goes back to a three-luminance difference: measured against a
 * deuteranope response `healthy` is 157 and `saturated` is 154.
 *
 * ── Why it moved off the corner ──────────────────────────────
 *
 * It used to overhang the card's top-right corner, which was free when a header
 * row lived there. The meter runs edge to edge across that band now, so the disc
 * was sitting on the `shedAbove` tick — the same collision that stops the replica
 * pill from taking that corner.
 *
 * On the label line instead, just left of the count. Outside the card entirely, so
 * it covers nothing, and beside the two things a reader is already looking at.
 */
const STATUS_BADGE = { radius: 9, gap: 6 };

export const STATUS_BADGE_RADIUS = STATUS_BADGE.radius;

export const statusBadgeCentre = (position: Point, scale = 1): Point => ({
  x: replicaBadgeBounds(position, scale).minX - (STATUS_BADGE.gap + STATUS_BADGE.radius) * scale,
  y: labelCentreY(position, scale),
});

/**
 * What the pointer treats as the node, which includes its label.
 *
 * The label is drawn outside the card and still belongs to it — clicking a name
 * and having nothing happen would be a wart. So picking uses this and drawing
 * uses `cardBounds`. It is the one place in this module where the painter and the
 * picker deliberately disagree, and the disagreement is one-directional: the
 * pickable region is never smaller than what was painted.
 */
export const nodeHitBounds = (position: Point, open = 0): WorldRect => {
  const card = cardBounds(position, open);
  const scale = cardScale(open);

  return { ...card, maxY: card.maxY + LABEL_STACK_HEIGHT * scale };
};

/**
 * The two plates, adjacent, at the left of the control row.
 *
 * They used to flank the count. The count moved up to the label line, and they
 * closed together rather than keeping the hole it left — a pair of adjacent plates
 * is the ordinary stepper idiom, and the number it changes is still on the same
 * card, one line up.
 */
export interface StepperLayout {
  minus: WorldRect;
  plus: WorldRect;
}

export const stepperLayout = (position: Point, scale = 1): StepperLayout => {
  const bounds = nodeBounds(position, scale);
  const y = rowCentreY(position, scale);
  const plate = ROW.plate * scale;
  const gap = ROW.plateGap * scale;
  const left = bounds.minX + ROW.inset * scale;

  const at = (minX: number): WorldRect => ({
    minX,
    maxX: minX + plate,
    minY: y - plate / 2,
    maxY: y + plate / 2,
  });

  return { minus: at(left), plus: at(left + plate + gap) };
};

export const CONTROL_RADIUS = 11;

export const controlCentre = (position: Point, scale = 1): Point => ({
  x: nodeBounds(position, scale).maxX - ROW.controlInset * scale,
  y: rowCentreY(position, scale),
});

/** Deliberately larger than the glyph, the same way a port's hit area is. */
export const controlBounds = (position: Point, scale = 1): WorldRect => {
  const centre = controlCentre(position, scale);
  const reach = CONTROL_RADIUS * 1.5 * scale;

  return {
    minX: centre.x - reach,
    maxX: centre.x + reach,
    minY: centre.y - reach,
    maxY: centre.y + reach,
  };
};

/**
 * The body: what the card shows once it is open.
 *
 * No stepper row any more — the row carries it permanently, so the body is the
 * status in words and the figures. Two columns for the stats, which is what keeps
 * an open card from being absurd: five figures down one column is 90 units and
 * paired they are 54.
 *
 * One layout object rather than an anchor function per part. Indexing `stats[3]`
 * cannot pick the label of a row it did not mean.
 */
const BODY = {
  inset: 12,
  padTop: 10,
  padBottom: 10,
  statusHeight: 18,
  statHeight: 18,
  statRows: 3,
  gap: 6,
  get height() {
    return (
      this.padTop + this.statusHeight + this.gap + this.statRows * this.statHeight + this.padBottom
    );
  },
};

export const CARD_BODY_HEIGHT = BODY.height;

export interface CardBodyLayout {
  /** Left-anchored, full width. */
  status: Point;
  /** Row-major, two per row: label left-anchored, value right-anchored. */
  stats: { label: Point; value: Point }[];
}

export const cardBodyLayout = (position: Point, scale = 1): CardBodyLayout => {
  const strip = nodeBounds(position, scale);
  const left = strip.minX + BODY.inset * scale;
  const right = strip.maxX - BODY.inset * scale;
  const midpoint = (strip.minX + strip.maxX) / 2;
  const gap = BODY.gap * scale;

  // Downward from the card's foot, so a row's y falls as its index rises.
  const statusY = strip.minY - (BODY.padTop + BODY.statusHeight / 2) * scale;
  const firstStatY = statusY - (BODY.statusHeight / 2 + BODY.statHeight / 2) * scale - gap;

  return {
    status: { x: left, y: statusY },
    stats: Array.from({ length: BODY.statRows * 2 }, (_, index) => {
      const y = firstStatY - Math.floor(index / 2) * BODY.statHeight * scale;
      const isRightColumn = index % 2 === 1;

      return {
        label: { x: isRightColumn ? midpoint + gap : left, y },
        value: { x: isRightColumn ? right : midpoint - gap, y },
      };
    }),
  };
};

/**
 * Smaller than it was, because two ports on one edge have to clear each other. At
 * the old radius of 11 their discs overlapped.
 */
export const PORT_RADIUS = 8;

export interface PortAnchor {
  key: string;
  side: "in" | "out";
  point: Point;
}

/**
 * Inputs on the left edge, outputs on the right, spread evenly along it.
 *
 * Left to right because that is how a request path reads, and because
 * drag-from-output is the primary way nodes get added.
 */
export function portAnchors(position: Point, component: ComponentDef, scale = 1): PortAnchor[] {
  const bounds = nodeBounds(position, scale);
  const spread = (index: number, count: number) =>
    bounds.minY + ((index + 1) / (count + 1)) * (bounds.maxY - bounds.minY);

  const inputs = component.ports.in ?? [];
  const outputs = component.ports.out ?? [];

  return [
    ...inputs.map((port, index) => ({
      key: port.key,
      side: "in" as const,
      point: { x: bounds.minX, y: spread(index, inputs.length) },
    })),
    ...outputs.map((port, index) => ({
      key: port.key,
      side: "out" as const,
      point: { x: bounds.maxX, y: spread(index, outputs.length) },
    })),
  ];
}

/** A port's hit area, which is deliberately larger than the dot that marks it. */
export const portBounds = (anchor: PortAnchor, scale = 1): WorldRect => {
  const reach = PORT_RADIUS * 1.8 * scale;

  return {
    minX: anchor.point.x - reach,
    maxX: anchor.point.x + reach,
    minY: anchor.point.y - reach,
    maxY: anchor.point.y + reach,
  };
};
