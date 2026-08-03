import type { Point } from "./projection";
import type { ComponentDef } from "./schema";

/**
 * Where the parts of a node are, on the ground, in world units.
 *
 * One module because the renderer and the hit tests must agree exactly. A
 * painter and a picker with their own idea of where the `+` button sits is a
 * bug you chase with a mouse and never reproduce in a test — so neither owns
 * the answer, and both ask here.
 */

/** Roughly 3.5 × 2 minor grid cells. */
export const NODE_FOOTPRINT = { width: 168, height: 96 };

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
 * The replica stepper, seated on the node's near edge.
 *
 * The only parameter with permanent space on the face. Everything else lives in
 * the inspector, because replicas are the one thing you reach for repeatedly
 * while reading a graph — scaling a service is the answer to the question the
 * whole tool exists to ask, and a panel round trip for it would be the
 * difference between poking at a design and editing one.
 */
const STEPPER = { size: 30, inset: 8 };

export const stepperBounds = (position: Point, delta: -1 | 1): WorldRect => {
  const bounds = nodeBounds(position);
  const centreX =
    delta === -1
      ? bounds.minX + STEPPER.inset + STEPPER.size / 2
      : bounds.maxX - STEPPER.inset - STEPPER.size / 2;
  // `minY` is the near edge: world y grows away from the viewer, so this is the
  // corner closest to the person clicking it.
  const centreY = bounds.minY + STEPPER.inset + STEPPER.size / 2;

  return {
    minX: centreX - STEPPER.size / 2,
    maxX: centreX + STEPPER.size / 2,
    minY: centreY - STEPPER.size / 2,
    maxY: centreY + STEPPER.size / 2,
  };
};

/**
 * The failing badge, and the header band's far corner.
 *
 * Declared before the header because the header derives from it: the badge
 * overhangs the corner the replica count is anchored to, so one of them has to
 * know the other's size.
 */
const ERROR_BADGE = { radius: 8, overhang: 2 };

/**
 * The header band, across the far edge.
 *
 * The face used to be an undifferentiated box with a four-word caption in the
 * middle of it — name, replica count, utilisation, latency — all one colour at
 * one size. Nothing said which half of that would move when you dragged the
 * traffic slider, so the whole face read as one undifferentiated readout and
 * the name got the same weight as the number you were watching.
 *
 * The band draws the line, and the line is sharper than "identity vs state":
 * ABOVE it is what the DOCUMENT says, below it is what `solve()` RETURNED. Drag
 * the traffic slider and only the lower half moves; edit the scene and only the
 * upper half does. That is a property a reader can learn once and then rely on.
 *
 * It is also why the replica count sits up here rather than with the bar,
 * despite being a number you edit constantly: `replicas` is held by the scene,
 * not computed from it. The steppers that change it stay on the near edge,
 * because a control belongs under the pointer rather than beside its readout —
 * which is the same argument that used to keep the bar and the steppers apart,
 * now made about the thing it is actually true of.
 */
const HEADER = {
  height: 24,
  iconInset: 18,
  /** Between the mark's edge and the first letter of the name. */
  nameGap: 6,
  /** Enough that the badge, which overhangs this corner, never covers the count. */
  replicaInset: ERROR_BADGE.radius + ERROR_BADGE.overhang + 4,
};

export const headerBandBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);

  return { ...bounds, minY: bounds.maxY - HEADER.height };
};

/** The band's own centre line. Every part of the header sits on it. */
const headerCentreY = (position: Point): number => nodeBounds(position).maxY - HEADER.height / 2;

/**
 * The type mark, at the head of the band.
 *
 * It was first put in a corner, which is where it does not fit — the far edge
 * belongs to the bar and the near edge is both steppers. Then it went beside a
 * centred caption, which worked but looked arbitrary, because a mark aligned to
 * the left of centred text is aligned to nothing. The band is what it was
 * missing: left-aligned in a row that is itself left-aligned.
 */
export const TYPE_ICON_RADIUS = 9;

export const typeIconCentre = (position: Point): Point => ({
  x: nodeBounds(position).minX + HEADER.iconInset,
  y: headerCentreY(position),
});

/** Left-anchored, starting where the mark ends. */
export const nameAnchor = (position: Point): Point => ({
  x: nodeBounds(position).minX + HEADER.iconInset + TYPE_ICON_RADIUS + HEADER.nameGap,
  y: headerCentreY(position),
});

/** Right-anchored, at the other end of the band. */
export const replicaAnchor = (position: Point): Point => ({
  x: nodeBounds(position).maxX - HEADER.replicaInset,
  y: headerCentreY(position),
});

/**
 * The utilisation bar, hung under the band.
 *
 * It sat on the far edge until the band took that edge, and the move is a small
 * loss worth naming: the old comment argued the bar and the steppers belonged at
 * opposite edges, so the pointer stayed off the number it was there to watch.
 * They are one row closer now. The argument survives where it was always
 * strongest — the count the steppers change is at the far edge, further from
 * them than it has ever been.
 *
 * Inset rather than full-bleed. Flush under the rule would be the tidier card,
 * but an empty track running edge to edge reads as a second band rather than as
 * a meter at zero, and an idle node is the common case.
 */
const UTILISATION_BAR = { height: 9, inset: 9, gapUnderHeader: 3 };

export const utilisationBarBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);
  const top = bounds.maxY - HEADER.height - UTILISATION_BAR.gapUnderHeader;

  return {
    minX: bounds.minX + UTILISATION_BAR.inset,
    maxX: bounds.maxX - UTILISATION_BAR.inset,
    maxY: top,
    minY: top - UTILISATION_BAR.height,
  };
};

/**
 * The state readout, centred in what the bar and the steppers leave it.
 *
 * Derived rather than placed. The face is 96 units holding four rows and the
 * slack between them is single digits, so a constant nudged in one place and
 * forgotten in another overlaps rather than looking slightly off — and it would
 * overlap on the one row that carries the numbers. Taking the midpoint means
 * resizing the header or the bar carries this with it.
 */
export const readoutAnchor = (position: Point): Point => ({
  x: position.x,
  y: (utilisationBarBounds(position).minY + stepperBounds(position, -1).maxY) / 2,
});

/**
 * The filled portion, clamped to the track.
 *
 * A bar cannot show 320% — it runs out of node — so past 100% it is full and
 * the readout beside it carries the number. That is a real limitation of the
 * form rather than a rounding choice, which is why `status` colours the whole
 * face: the colour still moves after the bar has stopped being able to.
 */
export const utilisationFillBounds = (position: Point, utilisation: number): WorldRect => {
  const track = utilisationBarBounds(position);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The badge that marks a node as failing, pinned to the far corner.
 *
 * Pinned rather than inset, in the app-icon idiom: centred a couple of units
 * inside the corner so it overhangs it. That is what lets it share the corner
 * with the replica count instead of displacing it — the count is inset to clear
 * exactly this, and the badge is absent most of the time.
 *
 * `maxX`/`maxY` is the top-right corner on screen: world y grows away from the
 * viewer under this camera, so the far edge draws upward.
 */
export const ERROR_BADGE_RADIUS = ERROR_BADGE.radius;

export const errorBadgeCentre = (position: Point): Point => {
  const bounds = nodeBounds(position);

  return {
    x: bounds.maxX - ERROR_BADGE.overhang,
    y: bounds.maxY - ERROR_BADGE.overhang,
  };
};

export const PORT_RADIUS = 11;

export interface PortAnchor {
  key: string;
  side: "in" | "out";
  point: Point;
}

/**
 * Inputs on the left edge, outputs on the right, spread evenly along it.
 *
 * Left to right because that is how a request path reads, and because
 * drag-from-output is the primary way nodes get added — a port on the far edge
 * of a pitched quad would be the hardest pixel on the face to hit.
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
  minX: anchor.point.x - PORT_RADIUS * 1.6,
  maxX: anchor.point.x + PORT_RADIUS * 1.6,
  minY: anchor.point.y - PORT_RADIUS * 1.6,
  maxY: anchor.point.y + PORT_RADIUS * 1.6,
});
