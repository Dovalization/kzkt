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
 * The utilisation bar, seated on the node's far edge.
 *
 * Opposite the stepper on purpose. Those are the two halves of the loop this
 * tool exists for — change the replicas, read what it did — and putting them at
 * opposite edges keeps the pointer off the number it is meant to be watching.
 *
 * Here rather than in the renderer because it is a rule about where a node's
 * parts are, and `node-geometry` is where the painter and the picker agree on
 * that. Nothing picks the bar today; it will read as clickable long before it
 * is, and the answer should already be in one place when it becomes so.
 */
const UTILISATION_BAR = { height: 9, inset: 9 };

export const utilisationBarBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);

  return {
    minX: bounds.minX + UTILISATION_BAR.inset,
    maxX: bounds.maxX - UTILISATION_BAR.inset,
    maxY: bounds.maxY - UTILISATION_BAR.inset,
    minY: bounds.maxY - UTILISATION_BAR.inset - UTILISATION_BAR.height,
  };
};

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
 * inside the corner so it overhangs slightly, which is what lets it sit clear
 * of the utilisation bar without shortening it. The bar runs to `maxX - 9`, and
 * a badge inset far enough to clear it would have needed the bar permanently
 * shorter for a mark that is usually absent.
 *
 * `maxX`/`maxY` is the top-right corner on screen: world y grows away from the
 * viewer under this camera, so the far edge draws upward.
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
 * The type mark, left of the caption.
 *
 * Not in a corner, which is where it was first put and where it does not fit.
 * The far edge belongs to the utilisation bar, whose track runs the full width
 * between the insets, so a nine-unit mark in either far corner lands on top of
 * the fill — and the fill's leading edge is the most-read pixel on the face.
 * The near edge is both steppers. What is actually free is the band the caption
 * sits in: the name is centred and short, so the left of that row is empty.
 *
 * Seated on the caption's own centre line — `position.y + 8`, the offset
 * `drawLabels` uses — so the mark and the name read as one row rather than as
 * two things that happen to be near each other.
 */
const TYPE_ICON = { radius: 9, inset: 18, captionOffsetY: 8 };

export const TYPE_ICON_RADIUS = TYPE_ICON.radius;

export const typeIconCentre = (position: Point): Point => ({
  x: nodeBounds(position).minX + TYPE_ICON.inset,
  y: position.y + TYPE_ICON.captionOffsetY,
});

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
