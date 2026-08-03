import type { Point } from "./projection";
import type { ComponentDef } from "./schema";

/**
 * Where the parts of a node are, on the ground, in world units.
 *
 * One module because the renderer and the hit tests must agree exactly. A
 * painter and a picker with their own idea of where the `+` button sits is a
 * bug you chase with a mouse and never reproduce in a test — so neither owns
 * the answer, and both ask here.
 *
 * ── The face ─────────────────────────────────────────────────
 *
 * ```
 *  +48  ┌──────────────────────────────────┐  maxY
 *       │ ⬢  App Server              ⧗     │  identity, and the status mark
 *  +24  ├──────────────────────────────────┤
 *       │  [−]         ×6         [+]      │  what the DOCUMENT says
 *   -6  │                                  │     (plates on hover or selection)
 *  -23  │  333%                   93% err  │  what SOLVE() found
 *  -41  │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┊░░░░░░░░░░│  the gauge
 *  -48  └──────────────────────────────────┘  minY
 * ```
 *
 * Top to bottom is identity, then configuration, then consequence — so the rule
 * under the header still divides the document from the solver, with the replica
 * count on the document's side of it where it belongs. Scaling something and
 * reading what it did are the two halves of the loop this tool exists for, and
 * they are now one above the other rather than at opposite edges.
 *
 * ── Two constraints found by arithmetic, not by taste ────────
 *
 * A second body row does NOT fit. 24 + 28 + 7 leaves 35 units, which one
 * 18-unit line uses with 8.5 clear either side. Two would overlap with no gaps
 * at all — so `node-labels` puts several competing facts through one slot in
 * priority order rather than giving each a row.
 *
 * A third slot on the numbers row does not fit either, and that one was tried
 * before it was measured. Anchored left, centre and right, the widest realistic
 * set — `>999%`, `12.3k queued`, `100% err` — is about 219 screen pixels of text
 * on a face 168 units wide, and the centre ran straight through the right. Two
 * corner slots, one per bottom corner, is the limit. Each still has its own
 * anchor, so either can be absent without moving the other.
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
 * The failing badge, and the corner the header shares with it.
 *
 * Declared first because the header derives from it: the badge overhangs the
 * corner the status mark is anchored to, so one of them has to know the other's
 * size.
 *
 * Pinned rather than inset, in the app-icon idiom — centred a couple of units
 * inside the corner so it hangs over it. `maxX`/`maxY` is the top-right corner
 * on screen: world y grows away from the viewer, so the far edge draws upward.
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
 * The header band, across the far edge.
 *
 * The status mark is the one piece of solver output allowed above the rule, and
 * it earns the place twice over. It is what you scan a whole graph for. And a
 * GLYPH is what makes status legible without hue: measured against a deuteranope
 * response, `healthy` and `saturated` are three luminance apart, so the single
 * most important distinction on the board — fine against on fire — was surviving
 * only in the weakest channel left.
 */
const HEADER = {
  height: 24,
  iconInset: 18,
  /** Between the mark's edge and the first letter of the name. */
  nameGap: 6,
  /** Clear of the failing badge, which overhangs this corner. */
  statusInset: ERROR_BADGE.radius + ERROR_BADGE.overhang + 4 + 8,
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
 * It was first put in a corner, which is where it does not fit, then beside a
 * centred caption, which worked but looked arbitrary — a mark aligned to the
 * left of centred text is aligned to nothing. The band is what it needed:
 * left-aligned in a row that is itself left-aligned.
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

/**
 * The status mark, at the other end of the band.
 *
 * Drawn only when the status is worth marking, which is neither `idle` nor
 * `healthy` — the default earns no badge, on the same principle the registry's
 * `doesNot` field runs on. A graph where every node carries a mark has told you
 * nothing about which one to look at.
 */
export const STATUS_GLYPH_RADIUS = 8;

export const statusGlyphCentre = (position: Point): Point => ({
  x: nodeBounds(position).maxX - HEADER.statusInset,
  y: headerCentreY(position),
});

/**
 * The utilisation gauge, along the foot of the card.
 *
 * Full-bleed, which reverses what this file argued a commit ago — that an empty
 * track running edge to edge would read as a second structural band rather than
 * a meter at zero. Two things changed. It is at the FOOT now rather than under
 * the header rule, so there is no band above it to be mistaken for a pair with.
 * And it no longer carries status colour, so an empty gauge is one flat dark
 * strip at the bottom edge of a card — which is what a gauge at zero looks like.
 *
 * Edge to edge is the point of moving it: every node's gauge starts and ends at
 * the same place, so two of them at a glance are directly comparable lengths
 * rather than two bars whose ends you have to find first.
 */
const GAUGE = { height: 7 };

export const utilisationBarBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);

  return { ...bounds, maxY: bounds.minY + GAUGE.height };
};

/**
 * The filled portion, clamped to the track.
 *
 * A gauge cannot show 320% — it runs out of node — so past 100% it is full and
 * the row above has to carry the figure. That is a real limitation of the form,
 * and it is now the RULE for what the left slot says: the text exists to say
 * what the gauge cannot. It used to be covered by the fill's status colour,
 * which kept moving after the length had stopped. The colour is gone, so the
 * number has to be there.
 */
export const utilisationFillBounds = (position: Point, utilisation: number): WorldRect => {
  const track = utilisationBarBounds(position);
  const filled = Math.min(1, Math.max(0, utilisation));

  return { ...track, maxX: track.minX + (track.maxX - track.minX) * filled };
};

/**
 * The replica count, and the two plates that change it.
 *
 * The plates draw only while the node is hovered or selected, which is what
 * bought back a third of the face. This file argued the opposite until now —
 * that replicas are the one parameter you reach for repeatedly, so they deserve
 * permanent space — and the reversal is narrower than it sounds: the COUNT is
 * permanent, and the plates arrive either side of a number that was already
 * there, so revealing them moves nothing.
 *
 * Selection matters as much as hover and is not a nicety. A touch pointer has no
 * hover at all, so tap-to-select is the only way the plates are reachable
 * without a mouse — and `pickAt` has to agree, or a tap on an invisible plate
 * would change a replica count nobody could see.
 *
 * Inset 16 rather than 8 so the plates clear the port discs, which reach
 * `minX + 11` at the vertical middle where this band sits. 12 clears it
 * arithmetically and still reads as touching, which is the sort of thing only
 * looking at it catches.
 */
const STEPPER = { size: 28, inset: 16, gapBelowHeader: 2 };

/** The band the count and the plates share. */
const stepperBandBounds = (position: Point): WorldRect => {
  const bounds = nodeBounds(position);
  const top = bounds.maxY - HEADER.height - STEPPER.gapBelowHeader;

  return { ...bounds, maxY: top, minY: top - STEPPER.size };
};

export const stepperBounds = (position: Point, delta: -1 | 1): WorldRect => {
  const band = stepperBandBounds(position);
  const centreX =
    delta === -1
      ? band.minX + STEPPER.inset + STEPPER.size / 2
      : band.maxX - STEPPER.inset - STEPPER.size / 2;

  return {
    ...band,
    minX: centreX - STEPPER.size / 2,
    maxX: centreX + STEPPER.size / 2,
  };
};

/** Centred between the plates, so they arrive around it rather than push it. */
export const replicaAnchor = (position: Point): Point => rectCentre(stepperBandBounds(position));

/**
 * The three slots on the numbers row: utilisation, the notable thing, latency.
 *
 * Centred between the stepper band and the gauge, so resizing either carries the
 * row rather than silently overlapping it. `left` and `right` are inset 14 to
 * clear the port discs — a two-port node puts one at this height, and it reaches
 * `minX + 11`.
 */
export type BodySlot = "left" | "centre" | "right";

const BODY_INSET = 14;

export const bodySlotAnchor = (position: Point, slot: BodySlot): Point => {
  const bounds = nodeBounds(position);
  const y = (stepperBandBounds(position).minY + utilisationBarBounds(position).maxY) / 2;

  if (slot === "left") return { x: bounds.minX + BODY_INSET, y };
  if (slot === "right") return { x: bounds.maxX - BODY_INSET, y };
  return { x: position.x, y };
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
  minX: anchor.point.x - PORT_RADIUS * 1.6,
  maxX: anchor.point.x + PORT_RADIUS * 1.6,
  minY: anchor.point.y - PORT_RADIUS * 1.6,
  maxY: anchor.point.y + PORT_RADIUS * 1.6,
});
