import { type Graphics } from "pixi.js";

import { placedNodes } from "@/engine/layout";
import {
  cardBounds,
  cardScale,
  nodeBounds,
  rectCentre,
  replicaBadgeBounds,
  stackDepth,
  stackedCardBounds,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  stepperLayout,
  utilisationBarBounds,
  utilisationFillBounds,
  type WorldRect,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { PORT_RADIUS, portAnchors } from "@/engine/port-geometry";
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

      // The divider under the control row, which only exists once there is a body
      // below it to divide from — the closed card's own edge does that job.
      if (open > 0.02) {
        const foot = nodeBounds(position, grown).minY;
        const left = projector.project({ x: card.minX, y: foot });
        const right = projector.project({ x: card.maxX, y: foot });

        graphics
          .moveTo(left.x, left.y)
          .lineTo(right.x, right.y)
          .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 0.55 * open });
      }

      drawReplicaBadge(graphics, projector, position, scale * grown, grown);
      drawStepper(graphics, projector, position, scale * grown, grown);

      if (state) {
        drawUtilisationBar(graphics, projector, position, state, component, scale * grown, grown);

        // After the gauge, so the badge overlaps its corner rather than the reverse.
        const badge = badgeColourFor(state);
        if (badge !== undefined)
          drawStatusBadge(graphics, projector, position, badge, scale * grown, open);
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
 * The pill at the head of the label line, which the count sits in.
 *
 * Drawn as a screen-space rounded rect rather than a traced world quad, because
 * `roundRect` needs a radius in the units it is drawing in and a corner radius is
 * a screen property — a world radius would round harder as you zoomed out. Square
 * on, a world rect maps to a screen rect, so projecting two corners is enough.
 */
const drawReplicaBadge = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
  grown: number,
): void => {
  const bounds = replicaBadgeBounds(position, grown);
  const topLeft = projector.project({ x: bounds.minX, y: bounds.maxY });
  const bottomRight = projector.project({ x: bounds.maxX, y: bounds.minY });
  const height = bottomRight.y - topLeft.y;

  graphics
    .roundRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, height, height / 2)
    .fill({ color: PALETTE.stepperFill, alpha: 0.95 })
    .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 0.8 });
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
  open: number,
): void => {
  const centre = projector.project(statusBadgeCentre(position, open));
  const radius = Math.max(3, STATUS_BADGE_RADIUS * scale);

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
  scale: number,
  grown: number,
): void => {
  const shedAbove = component?.capacity.shedAbove;
  if ((component?.capacity.rpsPerReplica ?? 0) <= 0) return;

  const track = utilisationBarBounds(position, grown);

  // One track, no frame and no cells. The battery layout is recorded in
  // `node-geometry` along with why it came out: a chunky bar already carrying its
  // own reading and a `shedAbove` tick had no room left for dividers as well.
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

  const filled = utilisationFillBounds(position, state.utilisation, grown);

  // Below about a unit the quad degenerates and Pixi draws a hairline at the left
  // edge, which reads as load on a node that has none.
  if (filled.maxX - filled.minX > 1 && traceRect(graphics, projector, filled)) {
    // Dimmed, because the meter's own reading is drawn ON it — a saturated fill
    // would swallow the light text where the two overlap.
    graphics.fill({ color: PALETTE.gauge, alpha: 0.55 });
  }

  /*
   * Where the component's own `shedAbove` sits, as a tick on the scale.
   *
   * The registry's number, not one derived from the current load — the whole value
   * of it is that it stays put while the fill moves past it. Without it, 85% and
   * 95% look like "quite full" and "quite full".
   *
   * A SHORT tick hanging from the top rather than a full-height line, kept from
   * the segmented round: full height it looked like a cell divider, and now that
   * there are no cells it would still compete with the reading printed beside it.
   */
  if (shedAbove === undefined || shedAbove <= 0 || shedAbove >= 1) return;

  const markX = track.minX + (track.maxX - track.minX) * shedAbove;
  const top = projector.project({ x: markX, y: track.maxY });
  const bottom = projector.project({ x: markX, y: track.maxY - (track.maxY - track.minY) * 0.4 });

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
