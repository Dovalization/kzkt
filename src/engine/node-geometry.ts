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
 * ── The strip ────────────────────────────────────────────────
 *
 * ```
 *  +24  ┌────────────────────────────────────────────┐  maxY
 *   +3  │ ⬢  App Server                  ×6   [⚠]    │
 *  -18  ├────────────────────────────────────────────┤
 *  -24  │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┊░░░░░░░░░░░░░░░░░│  the gauge
 *       └────────────────────────────────────────────┘  minY
 * ```
 *
 * One row and a gauge. 192 × 48 — 43% LESS area than the 168 × 96 card it
 * replaces, so roughly twice as many nodes fit on a screen, and a chain of them
 * reads as a pipeline rather than as a row of dashboards.
 *
 * ── Why nothing else is on it ────────────────────────────────
 *
 * Because it does not fit, measured rather than judged. At 15px the icon plus a
 * name like `NoSQL Store` is ~115 units, the status mark 16, the count 22 — 153
 * of 168 on the old width, which is why this is 192 wide rather than 168. There
 * is no room left for a figure, labelled or otherwise, and none at all for the
 * `[−] ×6 [+]` plates, which need 66 units on their own.
 *
 * So every NUMBER lives in the hover reveal — an HTML panel, where a label
 * beside a value costs nothing and there is no world-space width budget. The
 * board answers "what shape is this system, and where does it hurt". The reveal
 * answers "by how much".
 *
 * The replica stepper went with them, which reverses what this file argued for
 * two revisions. The argument was that a panel round trip would be "the
 * difference between poking at a design and editing one" — and it stands, which
 * is why the reveal appears UNDER THE POINTER rather than in the sidebar. What
 * is gone is the round trip, not the immediacy; what is gained is a real button
 * a keyboard can reach.
 */

/** Four minor grid cells wide, one tall. */
export const NODE_FOOTPRINT = { width: 192, height: 48 };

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
 * The utilisation gauge, along the foot.
 *
 * Full-bleed, so every node's gauge starts and ends at the same place and two of
 * them at a glance are directly comparable lengths rather than two bars whose
 * ends you have to find first. It is also the only quantitative channel left on
 * the face, which is why it keeps the whole width.
 *
 * Neutral, not status-coloured. Length says how full; the status mark says how
 * bad. It used to say both at once, so a reader had to decide which question a
 * colour was answering.
 */
const GAUGE = { height: 6 };

export const utilisationBarBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);

  return { ...bounds, maxY: bounds.minY + GAUGE.height };
};

/**
 * The filled portion, clamped to the track.
 *
 * A gauge cannot show 320% — it runs out of node — so past 100% it is simply
 * full. Nothing on the face distinguishes 105% from 333% any more, and that is
 * the deliberate trade: the reveal carries the figure, and the status mark is
 * what tells you to open it.
 */
export const utilisationFillBounds = (position: Point, utilisation: number): WorldRect => {
  const track = utilisationBarBounds(position);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The failing badge, pinned to the far corner and overhanging it.
 *
 * The app-icon idiom: centred a couple of units inside the corner so the disc
 * hangs over it, which keeps it clear of the row without shortening anything.
 * `maxX`/`maxY` is the top-right corner on screen — world y grows away from the
 * viewer, so the far edge draws upward.
 */
const ERROR_BADGE = { radius: 8, overhang: 2 };

export const ERROR_BADGE_RADIUS = ERROR_BADGE.radius;

export const errorBadgeCentre = (position: Point): Point => {
  const bounds = nodeBounds(position);

  return {
    x: bounds.maxX - ERROR_BADGE.overhang,
    y: bounds.maxY - ERROR_BADGE.overhang,
  };
};

/**
 * The one content row: type mark, name, replica count, status mark.
 *
 * Centred in what the gauge leaves, so resizing the gauge carries it. Left to
 * right is identity, then scale, then state — which is also least to most
 * volatile, so the things that change sit together at one end.
 */
const ROW = {
  iconInset: 18,
  /** Between the mark's edge and the first letter of the name. */
  nameGap: 6,
  /** Right-anchored, left of the control. */
  replicaInset: 44,
  /** Clear of the failing badge, which overhangs this corner. */
  controlInset: 24,
};

const rowCentreY = (position: Point): number => {
  const bounds = nodeBounds(position);

  return (bounds.maxY + bounds.minY + GAUGE.height) / 2;
};

export const TYPE_ICON_RADIUS = 9;

export const typeIconCentre = (position: Point): Point => ({
  x: nodeBounds(position).minX + ROW.iconInset,
  y: rowCentreY(position),
});

/** Left-anchored, starting where the mark ends. */
export const nameAnchor = (position: Point): Point => ({
  x: nodeBounds(position).minX + ROW.iconInset + TYPE_ICON_RADIUS + ROW.nameGap,
  y: rowCentreY(position),
});

/** Right-anchored. The count stays on the face; only its controls moved. */
export const replicaAnchor = (position: Point): Point => ({
  x: nodeBounds(position).maxX - ROW.replicaInset,
  y: rowCentreY(position),
});

/**
 * The card, which is the strip plus however much of its body is open.
 *
 * Grows DOWNWARD, and that is the load-bearing choice rather than a stylistic
 * one. The strip keeps `maxY`, so the content row, the gauge and — critically —
 * every PORT stays exactly where it was. Edges attach to ports, so an opening
 * card does not drag its edges around with it, and `portAnchors` needs to know
 * nothing about expansion at all.
 *
 * It also LIFTS slightly — a few units out on every side, which is a scale-up
 * small enough that no port visibly leaves its edge and large enough to say
 * "this one is open" on a board where several cards are not. Three units at 192
 * wide is about 1.6%.
 *
 * `open` is a fraction rather than a boolean because it is what the renderer
 * eases. Picking uses the TARGET rather than this, so for the ~200ms of a growth
 * the hit area is ahead of the paint. That is a real inconsistency and a benign
 * one: the region it covers is the empty board just below a card, where there is
 * nothing else to hit.
 */
const LIFT = 3;

export const cardBounds = (position: Point, open = 0): WorldRect => {
  const strip = nodeBounds(position);
  const fraction = Math.min(1, Math.max(0, open));
  const lift = LIFT * fraction;

  return {
    minX: strip.minX - lift,
    maxX: strip.maxX + lift,
    maxY: strip.maxY + lift,
    minY: strip.minY - fraction * BODY.height - lift,
  };
};

/**
 * Where the node's one control sits, at the end of the row.
 *
 * This is an HTML button rather than anything drawn, and it does two jobs with
 * one element: it SHOWS the status as a glyph, and it OPENS the panel carrying
 * every figure the strip gave up. Those were separate — a Pixi-drawn status mark
 * and a hover — and collapsing them is what made room on a 192-unit row.
 *
 * A glyph rather than a hue because hue was not enough: measured against a
 * deuteranope response, `healthy` and `saturated` are three luminance apart, so
 * fine and on fire were arriving in the weakest channel left. Being a real
 * button now also means it has a focus ring, a label a screen reader can read,
 * and a keyboard path — none of which a shape in a canvas can have.
 *
 * The geometry stays here even though nothing in `render/` draws it, because the
 * rule this module exists for still applies: the thing that positions the button
 * and the thing that draws the face have to agree, and they are now in different
 * languages, which makes agreeing by accident less likely rather than more.
 */
export const CONTROL_RADIUS = 11;

export const controlCentre = (position: Point): Point => ({
  x: nodeBounds(position).maxX - ROW.controlInset,
  y: rowCentreY(position),
});

/** Deliberately larger than the glyph, the same way a port's hit area is. */
export const controlBounds = (position: Point): WorldRect => {
  const centre = controlCentre(position);
  const reach = CONTROL_RADIUS * 1.5;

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
 * ```
 *  ┌────────────────────────────────────────────┐
 *  │ ⬢  App Server                  ×6   [⌄]    │  the strip — never moves
 *  │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┊░░░░░░░░░░░░░░░░░░░░░░░│
 *  ├────────────────────────────────────────────┤
 *  │  saturated — past capacity                 │
 *  │  replicas          [−]   6   [+]           │
 *  │  util      333%      p99      79.7ms       │
 *  │  errors     93%      shed        41%       │
 *  │  queued      18                            │
 *  └────────────────────────────────────────────┘
 * ```
 *
 * TWO COLUMNS for the stats, which is what keeps the open card from being absurd:
 * five figures down one column is 90 units of body, and paired they are 54. The
 * card is 192 wide and `p99 79.7ms` is about 69px at 13px, so two fit across with
 * room to spare — the same width that could not hold three slots on ONE row holds
 * two columns over three rows comfortably.
 *
 * One layout object rather than an anchor function per part. There are eleven
 * anchors here and eleven exported functions would be eleven chances for the
 * renderer to reach for the wrong one; indexing `stats[3]` cannot pick the label
 * of a row it did not mean.
 */
const BODY = {
  inset: 12,
  padTop: 10,
  padBottom: 10,
  statusHeight: 18,
  stepperHeight: 26,
  statHeight: 18,
  statRows: 3,
  gap: 5,
  plate: 20,
  get height() {
    return (
      this.padTop +
      this.statusHeight +
      this.gap +
      this.stepperHeight +
      this.gap +
      this.statRows * this.statHeight +
      this.padBottom
    );
  },
};

export const CARD_BODY_HEIGHT = BODY.height;

export interface CardBodyLayout {
  /** Left-anchored, full width. */
  status: Point;
  /**
   * The count sits BETWEEN its plates, so revealing them does not move it — it
   * is the same `Text` the strip shows at the row's end, re-anchored.
   *
   * Spaced by whole plate widths rather than by eye: `×12` is about 30 units and
   * the first attempt put the count 26 from the right edge, which ran it straight
   * through the `+`.
   */
  stepper: { minus: WorldRect; count: Point; plus: WorldRect };
  /** Row-major, two per row: label left-anchored, value right-anchored. */
  stats: { label: Point; value: Point }[];
}

export const cardBodyLayout = (position: Point): CardBodyLayout => {
  const strip = nodeBounds(position);
  const left = strip.minX + BODY.inset;
  const right = strip.maxX - BODY.inset;
  const midpoint = (strip.minX + strip.maxX) / 2;

  // Downward from the strip's foot, so a row's y falls as its index rises.
  const statusY = strip.minY - BODY.padTop - BODY.statusHeight / 2;
  const stepperY = statusY - BODY.statusHeight / 2 - BODY.gap - BODY.stepperHeight / 2;
  const firstStatY = stepperY - BODY.stepperHeight / 2 - BODY.gap - BODY.statHeight / 2;

  const plate = (centreX: number): WorldRect => ({
    minX: centreX - BODY.plate / 2,
    maxX: centreX + BODY.plate / 2,
    minY: stepperY - BODY.plate / 2,
    maxY: stepperY + BODY.plate / 2,
  });

  return {
    status: { x: left, y: statusY },
    stepper: {
      minus: plate(right - BODY.plate * 3.5),
      count: { x: right - BODY.plate * 2, y: stepperY },
      plus: plate(right - BODY.plate / 2),
    },
    stats: Array.from({ length: BODY.statRows * 2 }, (_, index) => {
      const y = firstStatY - Math.floor(index / 2) * BODY.statHeight;
      const isRightColumn = index % 2 === 1;

      return {
        label: { x: isRightColumn ? midpoint + BODY.gap : left, y },
        value: { x: isRightColumn ? right : midpoint - BODY.gap, y },
      };
    }),
  };
};

/**
 * How much room the name has before it reaches the count.
 *
 * Names are user-authored and were overflowing silently — straight off the end
 * of the face at any length. On a strip there is nowhere for overflow to go, so
 * `node-labels` measures against this and ellipsises.
 */
export const nameWidthBudget = (position: Point): number =>
  replicaAnchor(position).x - nameAnchor(position).x - ROW.replicaInset / 2;

/**
 * Smaller than it was, because the strip is 48 units tall and two ports on one
 * edge sit 16 apart. At the old radius of 11 their discs overlapped each other.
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
export function portAnchors(position: Point, component: ComponentDef): PortAnchor[] {
  const bounds = nodeBounds(position);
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
export const portBounds = (anchor: PortAnchor): WorldRect => ({
  minX: anchor.point.x - PORT_RADIUS * 1.8,
  maxX: anchor.point.x + PORT_RADIUS * 1.8,
  minY: anchor.point.y - PORT_RADIUS * 1.8,
  maxY: anchor.point.y + PORT_RADIUS * 1.8,
});
