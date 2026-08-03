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
 *  +60  ⬢  App Server                                   the label, OUTSIDE
 *  +36  ┌────────────────────────────────────────────┐┐┐  maxY, ×N deep
 *  +10  │  [−]   ×6   [+]                        ⌄   │││
 *  -16  ├──────┬──────┬──────┬──────┬──────┬─────────┤││
 *  -36  │▓▓▓▓▓▓│▓▓░░░░│  2.0k / 18.0k rps  │░░░░░░░░░│││  the meter
 *       └──────┴──────┴──────┴──────┴──────┴─────────┘┘┘  minY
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
 * ── Replicas say themselves three ways ───────────────────────
 *
 * The count, the stack of edges behind the card, and the number of segments in
 * the meter. Redundant on purpose, and each answers a different question: the
 * number is exact, the stack is glanceable across a whole board, and the segments
 * are what make the meter mean "six replicas' worth of capacity" rather than an
 * abstract percentage.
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
 * The meter along the foot: how much capacity is in use, out of how much there is.
 *
 * Chunky enough to carry its own reading, which is the point of the height. A
 * percentage alone never said what it was a percentage OF; `2.0k / 18.0k rps`
 * does, and the second figure is `replicas × rpsPerReplica` — so the meter
 * visibly grows when you press `+` rather than the fill merely shrinking.
 *
 * Segmented by replica, which is what ties the three readings of the count
 * together. Cells are drawn only while each is wide enough to read; past that the
 * bar is one cell, because thirty hairlines is a texture rather than a count.
 * `segmentCount` is where that gives out.
 */
const METER = { height: 20, minSegmentWidth: 7, segmentGap: 3, casing: 2.5 };

export const utilisationBarBounds = (position: Point, scale = 1): WorldRect => {
  const bounds = nodeBounds(position, scale);

  return { ...bounds, maxY: bounds.minY + METER.height * scale };
};

/**
 * The band the cells occupy: the meter inset by one gap on every side.
 *
 * ONE inset, not two. It had a casing inset as well and the two together left a
 * band of the card's own dark fill between the outline and the ground — which read
 * as a gap in the gauge rather than as its frame. The border colour now runs
 * edge to edge and the cells are punched into it, so the frame IS the ground and
 * every separator on the meter is the same thickness.
 */
export const meterInnerBounds = (position: Point, scale = 1): WorldRect => {
  const track = utilisationBarBounds(position, scale);
  const gap = METER.segmentGap * scale;

  return {
    minX: track.minX + gap,
    maxX: track.maxX - gap,
    minY: track.minY + gap,
    maxY: track.maxY - gap,
  };
};

/**
 * How many cells the meter can carry, or none.
 *
 * Zero for one replica — an undivided bar is already the right picture — and zero
 * again once the cells would be narrower than the eye can separate.
 */
export const segmentCount = (replicas: number): number => {
  if (replicas < 2) return 0;

  return NODE_FOOTPRINT.width / replicas >= METER.minSegmentWidth ? replicas : 0;
};

/**
 * The meter as discrete cells inside its casing, one per replica.
 *
 * CELLS WITH GAPS rather than dividers stroked over a continuous bar, and the
 * first attempt was the latter. It failed for a reason worth keeping: a divider
 * has to contrast with the dark track AND with the bright fill at once, and no
 * single colour does both — drawn in the card's own fill they vanished against the
 * track, and drawn light they would have vanished against the fill.
 *
 * Punching the gaps out instead makes the segmentation structural, so it cannot
 * fail to read: it is absence rather than a line. Each cell then takes the same
 * border as the casing, which is the battery-meter idiom nobody has to be taught.
 *
 * Returns the single inner rect when unsegmented, so a caller has one shape to
 * loop over either way rather than a branch.
 */
export const meterSegments = (position: Point, replicas: number, scale = 1): WorldRect[] => {
  const band = meterInnerBounds(position, scale);
  const count = segmentCount(replicas);
  if (count === 0) return [band];

  const gap = METER.segmentGap * scale;
  const cell = (band.maxX - band.minX - gap * (count - 1)) / count;

  return Array.from({ length: count }, (_, index) => ({
    ...band,
    minX: band.minX + index * (cell + gap),
    maxX: band.minX + index * (cell + gap) + cell,
  }));
};

/** Where the meter's own reading sits: centred on it. */
export const meterReadingAnchor = (position: Point, scale = 1): Point =>
  rectCentre(utilisationBarBounds(position, scale));

/**
 * The filled portion, clamped to the inside of the casing.
 *
 * Inside rather than across the whole track, because the casing is a border and
 * fill spilling onto it would read as the gauge leaking. The renderer clips this
 * per cell, so a segmented meter fills continuously and the gaps stay gaps.
 *
 * A meter cannot show 320% — it runs out of card — so past 100% it is simply
 * full. The reading on it says `58.0k / 18k rps`, which is the same fact stated in
 * a form that has no ceiling.
 */
export const utilisationFillBounds = (
  position: Point,
  utilisation: number,
  scale = 1,
): WorldRect => {
  const track = meterInnerBounds(position, scale);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The failing badge, pinned to the far corner and overhanging it.
 *
 * The app-icon idiom: centred a couple of units inside the corner so the disc
 * hangs over it. `maxX`/`maxY` is the top-right corner on screen — world y grows
 * away from the viewer, so the far edge draws upward.
 */
const ERROR_BADGE = { radius: 8, overhang: 2 };

export const ERROR_BADGE_RADIUS = ERROR_BADGE.radius;

export const errorBadgeCentre = (position: Point, scale = 1): Point => {
  const bounds = nodeBounds(position, scale);

  return {
    x: bounds.maxX - ERROR_BADGE.overhang * scale,
    y: bounds.maxY - ERROR_BADGE.overhang * scale,
  };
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
  /** Room for `×12`, plus air. */
  countWidth: 34,
  /** Clear of the failing badge, which overhangs this corner. */
  controlInset: 24,
};

const rowCentreY = (position: Point, scale = 1): number => {
  const bounds = nodeBounds(position, scale);

  return (bounds.maxY + bounds.minY + METER.height * scale) / 2;
};

/**
 * The type mark and the name, on their own line above the card.
 *
 * Left-aligned with the card's own edge, so a column of nodes reads as a column
 * of labels rather than as text floating at three different indents.
 */
const LABEL = { gap: 8, height: 16, iconInset: 8 };

export const TYPE_ICON_RADIUS = 9;

const labelCentreY = (position: Point, scale = 1): number =>
  nodeBounds(position, scale).maxY + (LABEL.gap + LABEL.height / 2) * scale;

export const typeIconCentre = (position: Point, scale = 1): Point => ({
  x: nodeBounds(position, scale).minX + (LABEL.iconInset + TYPE_ICON_RADIUS) * scale,
  y: labelCentreY(position, scale),
});

/** Left-anchored, starting where the mark ends. */
export const nameAnchor = (position: Point, scale = 1): Point => ({
  x:
    nodeBounds(position, scale).minX +
    (LABEL.iconInset + TYPE_ICON_RADIUS * 2 + ROW.nameGap) * scale,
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

  return { ...card, maxY: card.maxY + (LABEL.gap + LABEL.height) * scale };
};

export interface StepperLayout {
  minus: WorldRect;
  count: Point;
  plus: WorldRect;
}

export const stepperLayout = (position: Point, scale = 1): StepperLayout => {
  const bounds = nodeBounds(position, scale);
  const y = rowCentreY(position, scale);
  const plate = ROW.plate * scale;
  const gap = ROW.plateGap * scale;
  const count = ROW.countWidth * scale;
  const left = bounds.minX + ROW.inset * scale;

  const at = (minX: number): WorldRect => ({
    minX,
    maxX: minX + plate,
    minY: y - plate / 2,
    maxY: y + plate / 2,
  });

  return {
    minus: at(left),
    count: { x: left + plate + gap + count / 2, y },
    plus: at(left + plate + gap + count + gap),
  };
};

/** Where the count sits, which is the middle of the stepper group. */
export const replicaAnchor = (position: Point, scale = 1): Point =>
  stepperLayout(position, scale).count;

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
