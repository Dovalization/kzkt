import { type Graphics } from "pixi.js";

import { isFailing } from "@/engine/format";
import { placedNodes } from "@/engine/layout";
import {
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  headerBandBounds,
  nodeBounds,
  PORT_RADIUS,
  portAnchors,
  rectCentre,
  stepperBounds,
  utilisationBarBounds,
  utilisationFillBounds,
  type WorldRect,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE, STATUS_COLOUR } from "./palette";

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
  /** The node under the pointer, if any — see `revealsControls`. */
  hoveredNode: string | undefined,
  /** True while an edge is being pulled, which is when every port matters. */
  isConnecting: boolean,
): void => {
  graphics.clear();

  drawables.forEach(({ id, position, component, state }) => {
    const selected = selection.has(id);
    // Hover OR selection, because a touch pointer has no hover — tap-to-select
    // is the only way the plates are reachable without a mouse. `pickAt` is
    // gated on the same predicate, or a tap on an invisible plate would change
    // a replica count nobody could see.
    const revealsControls = selected || hoveredNode === id;
    const scale = projector.scaleAt(position);
    const status = state?.status;

    if (traceRect(graphics, projector, nodeBounds(position))) {
      graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 });
    }

    drawHeaderBand(graphics, projector, position, scale);

    if (state) {
      drawUtilisationBar(graphics, projector, position, state, component, scale);
      // After the bar, so the badge overlaps its corner rather than the reverse.
      drawErrorBadge(graphics, projector, position, state, scale);
    }

    if (revealsControls) {
      ([-1, 1] as const).forEach((delta) => {
        drawStepper(graphics, projector, position, delta, scale);
      });
    }

    // The outline goes on LAST, after the band. They share the far edge, and a
    // band filled over a stroke already drawn eats its inner half — which shows
    // up as one node in the graph having a thinner top edge than the rest.
    if (traceRect(graphics, projector, nodeBounds(position))) {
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
        width: Math.max(1, (selected ? 2.6 : 1.7) * scale),
      });
    }

    if (!component) return;

    // Six bright dots per node were competing with every state channel on the
    // board for attention, and they are only actionable during a drag. Faded at
    // rest, full while you are on the node or already pulling an edge — which is
    // when you need to see every port, not just this node's.
    const portAlpha = isConnecting || revealsControls ? 0.95 : 0.28;

    portAnchors(position, component).forEach((anchor) => {
      const centre = projector.project(anchor.point);
      graphics.circle(centre.x, centre.y, Math.max(2, PORT_RADIUS * scale)).fill({
        color: anchor.side === "out" ? PALETTE.portOut : PALETTE.portIn,
        alpha: portAlpha,
      });
    });
  });
};

/**
 * The header band: a lighter strip across the far edge, ruled off below.
 *
 * The rule is drawn as its own segment rather than as the band's stroke. A
 * stroked rectangle would also outline the three edges the band shares with the
 * face, doubling the node's own outline along them — and the doubling would be
 * offset by half a stroke width, so it would read as a misprint rather than as
 * a heavier line.
 */
const drawHeaderBand = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
): void => {
  const band = headerBandBounds(position);
  if (traceRect(graphics, projector, band)) {
    graphics.fill({ color: PALETTE.nodeHeader, alpha: 0.92 });
  }

  const left = projector.project({ x: band.minX, y: band.minY });
  const right = projector.project({ x: band.maxX, y: band.minY });

  graphics
    .moveTo(left.x, left.y)
    .lineTo(right.x, right.y)
    .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, 1 * scale), alpha: 0.75 });
};

type Segment = readonly [Point, Point];

/**
 * The glyph on a stepper plate: a minus, or a plus, as line segments.
 *
 * Segments rather than a font glyph because the plate is a quad on a receding
 * plane — a `Text` would sit at a fixed pixel size over a surface that does
 * not, and drift off the plate as the board tilts. A plus is a minus with one
 * more stroke, which is what this says.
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

/** One plate of the replica stepper, with its glyph on it. */
const drawStepper = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  delta: -1 | 1,
  scale: number,
): void => {
  const bounds = stepperBounds(position, delta);
  if (!traceRect(graphics, projector, bounds)) return;

  graphics
    .fill({ color: PALETTE.stepperFill, alpha: 0.9 })
    .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, 1 * scale) });

  const arm = (bounds.maxX - bounds.minX) * GLYPH_ARM_RATIO;

  stepperGlyph(rectCentre(bounds), arm, delta).forEach(([from, to]) => {
    const fromScreen = projector.project(from);
    const toScreen = projector.project(to);
    graphics
      .moveTo(fromScreen.x, fromScreen.y)
      .lineTo(toScreen.x, toScreen.y)
      .stroke({ color: PALETTE.stepperMark, width: Math.max(1, 1.8 * scale), cap: "round" });
  });
};

/**
 * The failing badge: a disc in the far corner with an exclamation knocked out.
 *
 * Screen space, like the port dots and unlike the stepper glyphs. The
 * distinction is what the mark IS: a stepper's plus sits ON a plate that is
 * part of the tilted face, so it leans with it, and a badge is pinned to a
 * point rather than painted on the surface. Drawn in world space the stroke
 * leaned inside a disc that did not, which read as a slash rather than a
 * warning.
 *
 * Present or absent, not scaled by rate. The caption beside it already carries
 * the magnitude (`100% err`), and a badge that grew would compete with the
 * utilisation bar for the same reading while saying it less precisely.
 */
const drawErrorBadge = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  scale: number,
): void => {
  if (!isFailing(state)) return;

  const centre = projector.project(errorBadgeCentre(position));
  const radius = Math.max(3, ERROR_BADGE_RADIUS * scale);

  graphics.circle(centre.x, centre.y, radius).fill({ color: PALETTE.error, alpha: 0.97 });

  // Screen y grows downward, so the stem is the smaller coordinate.
  graphics
    .moveTo(centre.x, centre.y - radius * 0.46)
    .lineTo(centre.x, centre.y + radius * 0.12)
    .stroke({ color: PALETTE.errorGlyph, width: Math.max(1, radius * 0.26), cap: "round" });

  graphics
    .circle(centre.x, centre.y + radius * 0.44, Math.max(0.7, radius * 0.15))
    .fill({ color: PALETTE.errorGlyph });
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
): void => {
  const shedAbove = component?.capacity.shedAbove;
  if ((component?.capacity.rpsPerReplica ?? 0) <= 0) return;

  const track = utilisationBarBounds(position);
  if (!traceRect(graphics, projector, track)) return;
  // Opaque, not 0.85 — bleeding the face through the track was half of why
  // it read as flat.
  graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

  if (state.utilisation > 0) {
    const fill = utilisationFillBounds(position, state.utilisation);
    // Below about a world unit the quad degenerates and Pixi draws a hairline
    // artefact at the left edge, which reads as a node under load when it is
    // not. A sliver of traffic is what the colour and the readout are for.
    if (fill.maxX - fill.minX > 1 && traceRect(graphics, projector, fill)) {
      graphics.fill({ color: PALETTE.gauge, alpha: 0.95 });
    }
  }

  // The registry's own number, not one derived from the current load — the
  // whole value of the tick is that it stays put while the fill moves past it.
  if (shedAbove === undefined || shedAbove <= 0 || shedAbove >= 1) return;

  const markX = track.minX + (track.maxX - track.minX) * shedAbove;
  const top = projector.project({ x: markX, y: track.minY });
  const bottom = projector.project({ x: markX, y: track.maxY });

  graphics
    .moveTo(top.x, top.y)
    .lineTo(bottom.x, bottom.y)
    .stroke({ color: PALETTE.labelDim, width: Math.max(0.8, 1.2 * scale), alpha: 0.85 });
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
