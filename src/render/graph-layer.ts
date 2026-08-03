import { type Graphics } from "pixi.js";

import { placedNodes } from "@/engine/layout";
import {
  cardBounds,
  cardScale,
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  meterInnerBounds,
  meterSegments,
  PORT_RADIUS,
  portAnchors,
  rectCentre,
  stackDepth,
  stackedCardBounds,
  stepperLayout,
  utilisationBarBounds,
  utilisationFillBounds,
  type WorldRect,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE, STATUS_COLOUR } from "./palette";
import { badgeColourFor } from "./type-glyphs";

import type { ComponentDef, NodeState, Scene, SolveResult } from "@/engine/schema";

/**
 * Everything on the board that is not the board: nodes, their faces, the edges
 * between them, and the two screen-space overlays.
 *
 * Split out of `scene.ts` when that file passed its line budget. The seam is a
 * real one — this module is pure drawing given a projector and a document,
 * while `scene.ts` owns the Pixi application and the frame loop.
 */

export interface PendingConnection {
  fromWorld: Point;
  toScreen: Point;
}

/** A world-space rectangle as a closed screen path. Every face part is one. */
const traceRect = (graphics: Graphics, projector: Projector, rect: WorldRect): boolean => {
  const corners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ].map((corner) => projector.project(corner));

  const [first, ...rest] = corners;
  if (!first) return false;

  graphics.moveTo(first.x, first.y);
  rest.forEach((point) => graphics.lineTo(point.x, point.y));
  graphics.closePath();

  return true;
};

export interface DrawableNode {
  id: string;
  position: Point;
  component: ComponentDef | undefined;
  replicas: number;
  depth: number;
  /** Eased 0..1. The frame loop owns the tween; this is where it lands. */
  open: number;
  /**
   * The solver's answer for this node, absent before the first solve. Handed
   * down with everything else rather than looked up here — this module reads no
   * store and holds no state, which is what keeps it drivable from a fixture.
   */
  state: NodeState | undefined;
}

/**
 * Far to near, so a nearer node overdraws the one behind it — the same order
 * `pickAt` resolves overlaps in. If the two disagreed, clicking the node you
 * can see would hit the one hidden behind it.
 */
export const drawableNodes = (
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
  openness: ReadonlyMap<string, number>,
  solution?: SolveResult,
): DrawableNode[] => {
  return (
    placedNodes(scene)
      .map(({ node, position }) => ({
        id: node.id,
        position,
        component: components.get(node.component),
        replicas: node.replicas,
        depth: projector.depthAt(position),
        open: openness.get(node.id) ?? 0,
        state: solution?.nodes[node.id],
      }))
      // Behind the camera, so there is nothing to draw and `project` would put it
      // on the wrong side of the vanishing point.
      .filter((drawable) => drawable.depth > 0)
      .sort((left, right) => right.depth - left.depth)
  );
};

export const drawNodes = (
  graphics: Graphics,
  projector: Projector,
  drawables: DrawableNode[],
  selection: ReadonlySet<string>,
  /** The node under the pointer, if any — brightens its ports. */
  hoveredNode: string | undefined,
  /** True while an edge is being pulled, which is when every port matters. */
  isConnecting: boolean,
): void => {
  graphics.clear();

  // Open cards last, so a body that overlaps the node below draws over it rather
  // than under. `drawables` is already sorted by depth, which square-on is one
  // value for every node, so this is the only ordering that carries information.
  [...drawables]
    .sort((left, right) => left.open - right.open)
    .forEach(({ id, position, component, state, replicas, open }) => {
      const selected = selection.has(id);
      // What the node reveals rather than states. The plates are gone, so this is
      // now only about the ports — but hover still matters for them, and selection
      // still counts because a touch pointer has no hover at all.
      const isAddressed = selected || hoveredNode === id;
      const scale = projector.scaleAt(position);
      const status = state?.status;

      const card = cardBounds(position, open);
      // Every part of this node is laid out at its own scale, so an open card
      // grows as one object rather than a box around unchanged contents.
      const grown = cardScale(open);

      // The replica stack, behind. Drawn before the card's own fill so the card
      // covers all but the sliver of each that makes it read as depth.
      Array.from({ length: stackDepth(replicas) }, (_, index) => index)
        .reverse()
        .forEach((index) => {
          if (!traceRect(graphics, projector, stackedCardBounds(position, open, index))) return;

          graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 }).stroke({
            // Dimmer the further back, which is the only cue that says these are
            // behind rather than beside.
            color: PALETTE.nodeStroke,
            width: Math.max(0.6, 1.2 * scale * grown),
            alpha: 0.75 / (index + 1),
          });
        });

      if (traceRect(graphics, projector, card)) {
        graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 });
      }

      // The divider under the strip, which only exists once there is a body below
      // it to divide from. The gauge sits just above it, so together they read as
      // the header rule an accordion has.
      if (open > 0.02) {
        const foot = utilisationBarBounds(position, grown).minY;
        const left = projector.project({ x: card.minX, y: foot });
        const right = projector.project({ x: card.maxX, y: foot });

        graphics
          .moveTo(left.x, left.y)
          .lineTo(right.x, right.y)
          .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 0.55 * open });
      }

      drawStepper(graphics, projector, position, scale * grown, grown);

      if (state) {
        drawUtilisationBar(
          graphics,
          projector,
          position,
          state,
          component,
          replicas,
          scale * grown,
          grown,
        );

        // After the gauge, so the badge overlaps its corner rather than the reverse.
        const badge = badgeColourFor(state);
        if (badge !== undefined)
          drawStatusBadge(graphics, projector, position, badge, scale * grown, grown);
      }

      // The outline goes on LAST, so nothing filled inside the card eats its inner
      // half — which shows up as one node in the graph having a thinner edge.
      if (traceRect(graphics, projector, card)) {
        // Selection wins the outline, because you need to know what you are about
        // to edit more than you need the status colour on that one node — and the
        // bar underneath is still carrying it.
        const outline = selected
          ? PALETTE.nodeSelected
          : status && status !== "idle"
            ? STATUS_COLOUR[status]
            : PALETTE.nodeStroke;

        graphics.stroke({
          color: outline,
          // An open card is lifted, so its edge carries a little more weight — the
          // same cue the outset gives, on the channel a 3-unit outset cannot.
          width: Math.max(1, (selected ? 2.6 : 1.7) * scale * grown),
        });
      }

      if (!component) return;

      // Six bright dots per node were competing with every state channel on the
      // board for attention, and they are only actionable during a drag. Faded at
      // rest, full while you are on the node or already pulling an edge — which is
      // when you need to see every port, not just this node's.
      const portAlpha = isConnecting || isAddressed ? 0.95 : 0.28;

      portAnchors(position, component, grown).forEach((anchor) => {
        const centre = projector.project(anchor.point);
        graphics.circle(centre.x, centre.y, Math.max(2, PORT_RADIUS * scale)).fill({
          color: anchor.side === "out" ? PALETTE.portOut : PALETTE.portIn,
          alpha: portAlpha,
        });
      });
    });
};

type Segment = readonly [Point, Point];

/**
 * The glyph on a stepper plate: a minus, or a plus, as line segments.
 *
 * Segments rather than a font glyph because the plate is a surface that scales
 * with the board, and a `Text` would hold a fixed pixel size over one that does
 * not. A plus is a minus with one more stroke, which is what this says.
 */
const stepperGlyph = (centre: Point, arm: number, delta: -1 | 1): Segment[] => {
  const horizontal: Segment = [
    { x: centre.x - arm, y: centre.y },
    { x: centre.x + arm, y: centre.y },
  ];
  if (delta === -1) return [horizontal];

  const vertical: Segment = [
    { x: centre.x, y: centre.y - arm },
    { x: centre.x, y: centre.y + arm },
  ];
  return [horizontal, vertical];
};

/** How much of the plate the glyph spans, as a fraction of its width. */
const GLYPH_ARM_RATIO = 0.28;

/**
 * The plates that step the replica count.
 *
 * Back in the canvas after a detour through HTML. Drawn only while the card is
 * open, and `pickAt` is gated on the same thing — the rule this pair lives by is
 * that the pointer agrees with the eye, so a control nobody can see is a control
 * nobody can hit.
 *
 * `alpha` ramps over the last tenth of the growth rather than the whole of it:
 * Pixi has no cheap clip here, so content faded in from the start would be
 * visible outside a card that had not finished growing.
 */
const drawStepper = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
  grown: number,
): void => {
  const stepper = stepperLayout(position, grown);

  ([stepper.minus, stepper.plus] as const).forEach((bounds, index) => {
    if (!traceRect(graphics, projector, bounds)) return;

    graphics
      .fill({ color: PALETTE.stepperFill, alpha: 0.9 })
      .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 1 });

    const arm = (bounds.maxX - bounds.minX) * GLYPH_ARM_RATIO;

    stepperGlyph(rectCentre(bounds), arm, index === 0 ? -1 : 1).forEach(([from, to]) => {
      const fromScreen = projector.project(from);
      const toScreen = projector.project(to);
      graphics
        .moveTo(fromScreen.x, fromScreen.y)
        .lineTo(toScreen.x, toScreen.y)
        .stroke({ color: PALETTE.stepperMark, width: Math.max(1, 1.6 * scale), cap: "round" });
    });
  });
};

/**
 * The disc behind the corner badge. The mark ON it is a pooled lucide glyph, so
 * this only has to be the coloured ground it is knocked out of.
 *
 * Screen space, like the port dots. A badge is pinned to a point rather than
 * painted on the surface, and drawing it in world space made its stroke lean
 * inside a disc that did not — which read as a slash rather than a warning.
 */
const drawStatusBadge = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  colour: number,
  scale: number,
  grown: number,
): void => {
  const centre = projector.project(errorBadgeCentre(position, grown));
  const radius = Math.max(3, ERROR_BADGE_RADIUS * scale);

  graphics.circle(centre.x, centre.y, radius).fill({ color: colour, alpha: 0.97 });
};

/**
 * The utilisation gauge: a track, a fill, and a tick where the node starts
 * shedding.
 *
 * The tick is what makes it readable as more than a progress indicator. Without
 * it, 85% and 95% look like "quite full" and "quite full"; with the component's
 * own `shedAbove` marked on the track, one of them is visibly past the line the
 * registry drew and the other is not.
 *
 * The fill is NEUTRAL now, not the status colour. Status was on three channels —
 * outline, fill and now a header glyph — and the gauge was the one paying for it:
 * it meant "how full" and "how bad" at once, so a reader had to decide which
 * question a colour was answering. Length says how full. The glyph says how bad.
 *
 * Not drawn at all for a node with no throughput ceiling. A client cannot
 * saturate, so an empty track on one is not a meter reading zero — it is a claim
 * that the node is idle, which is false while it passes 8,000 rps. The face's
 * left slot already suppresses the `0%` for the same reason; the gauge was still
 * asserting it.
 */
const drawUtilisationBar = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  component: ComponentDef | undefined,
  replicas: number,
  scale: number,
  grown: number,
): void => {
  const shedAbove = component?.capacity.shedAbove;
  if ((component?.capacity.rpsPerReplica ?? 0) <= 0) return;

  const track = utilisationBarBounds(position, grown);

  /*
   * THE CASING, as a solid ground rather than an outline.
   *
   * This is what the gaps between cells show, and it is why they read as dividers
   * rather than as holes punched in the bar. The cells are dark wells drawn over
   * it, so the frame, the dividers and the ends are one colour, one thickness and
   * one idea — a bar with no frame is a quantity, a bar in a frame is an
   * INSTRUMENT that says where full is while it is empty.
   *
   * A fill and not a stroke because a stroke needs an inset to sit inside, and an
   * inset plus the cells' own gap left a band of the card's dark fill between the
   * outline and the ground. That read as a gap in the gauge.
   *
   * The alternative — stroking a divider per cell over a continuous bar — was
   * tried and failed for a reason worth keeping: a divider has to contrast with the
   * dark track AND with the bright fill at once, and no single colour does both.
   */
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.nodeStroke, alpha: 0.9 });

  const fillTo = utilisationFillBounds(position, state.utilisation, grown).maxX;

  // One cell per replica, or one cell when the count would be too fine to read —
  // `meterSegments` collapses that, so this covers both without a branch.
  meterSegments(position, replicas, grown).forEach((cell) => {
    if (!traceRect(graphics, projector, cell)) return;
    graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

    // Clipped to this cell, so the fill runs continuously across the gauge while
    // the gaps stay gaps. Below a unit the quad degenerates and Pixi draws a
    // hairline at the left edge, which reads as load on an idle node.
    const filled = { ...cell, maxX: Math.min(cell.maxX, fillTo) };
    if (filled.maxX - filled.minX <= 1) return;
    if (!traceRect(graphics, projector, filled)) return;

    // Dimmed, because the meter's own reading is drawn ON it — a saturated fill
    // would swallow the light text where the two overlap.
    graphics.fill({ color: PALETTE.gauge, alpha: 0.55 });
  });

  /*
   * Where the component's own `shedAbove` sits, as a tick on the scale.
   *
   * The registry's number, not one derived from the current load — the whole value
   * of it is that it stays put while the fill moves past it. Without it, 85% and
   * 95% look like "quite full" and "quite full".
   *
   * A SHORT tick hanging from the casing rather than a full-height line, which is
   * what it was. Full height it was indistinguishable from the divider between two
   * cells, so on a segmented gauge it read as a stray seventh replica.
   */
  if (shedAbove === undefined || shedAbove <= 0 || shedAbove >= 1) return;

  const inner = meterInnerBounds(position, grown);
  const markX = inner.minX + (inner.maxX - inner.minX) * shedAbove;
  const top = projector.project({ x: markX, y: inner.maxY });
  const bottom = projector.project({ x: markX, y: inner.maxY - (inner.maxY - inner.minY) * 0.45 });

  graphics
    .moveTo(top.x, top.y)
    .lineTo(bottom.x, bottom.y)
    .stroke({ color: PALETTE.label, width: Math.max(0.8, 1.3 * scale), alpha: 0.9, cap: "round" });
};
/** Screen space, so it stays a rectangle while everything under it does not. */
export const drawOverlay = (
  graphics: Graphics,
  projector: Projector,
  rect: ScreenRect | undefined,
  pending: PendingConnection | undefined,
): void => {
  graphics.clear();

  if (rect) {
    graphics
      .rect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY)
      .fill({ color: PALETTE.marquee, alpha: 0.08 })
      .stroke({ color: PALETTE.marquee, width: 1, alpha: 0.7 });
  }

  if (!pending) return;

  const start = projector.project(pending.fromWorld);
  graphics
    .moveTo(start.x, start.y)
    .lineTo(pending.toScreen.x, pending.toScreen.y)
    .stroke({ color: PALETTE.nodeSelected, width: 2, alpha: 0.9, cap: "round" });
  graphics
    .circle(pending.toScreen.x, pending.toScreen.y, 4)
    .fill({ color: PALETTE.nodeSelected, alpha: 0.9 });
};
