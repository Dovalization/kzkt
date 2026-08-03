import { type Container, type Graphics, Text } from "pixi.js";

import { ERROR_FLOOR, formatErrorRate, formatUtilisation } from "@/engine/format";
import { placedNodes } from "@/engine/layout";
import {
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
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
): void => {
  graphics.clear();

  drawables.forEach(({ id, position, component, state }) => {
    const selected = selection.has(id);
    const scale = projector.scaleAt(position);
    const status = state?.status;

    if (traceRect(graphics, projector, nodeBounds(position))) {
      // Selection wins the outline, because you need to know what you are about
      // to edit more than you need the status colour on that one node — and the
      // bar underneath is still carrying it.
      const outline = selected
        ? PALETTE.nodeSelected
        : status && status !== "idle"
          ? STATUS_COLOUR[status]
          : PALETTE.nodeStroke;

      graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 }).stroke({
        color: outline,
        width: Math.max(1, (selected ? 2.6 : 1.7) * scale),
      });
    }

    if (state) {
      drawUtilisationBar(graphics, projector, position, state, component, scale);
      // After the bar, so the badge overlaps its corner rather than the reverse.
      drawErrorBadge(graphics, projector, position, state, scale);
    }

    ([-1, 1] as const).forEach((delta) => {
      drawStepper(graphics, projector, position, delta, scale);
    });

    if (!component) return;

    portAnchors(position, component).forEach((anchor) => {
      const centre = projector.project(anchor.point);
      graphics
        .circle(centre.x, centre.y, Math.max(2, PORT_RADIUS * scale))
        .fill({ color: anchor.side === "out" ? PALETTE.portOut : PALETTE.portIn, alpha: 0.95 });
    });
  });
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
 * The utilisation bar: a track, a fill, and a tick where the node starts
 * shedding.
 *
 * The tick is what makes the bar readable as more than a progress indicator.
 * Without it, 85% and 95% look like "quite full" and "quite full"; with the
 * component's own `shedAbove` marked on the track, one of them is visibly past
 * the line the registry drew and the other is not.
 */
const drawUtilisationBar = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  component: ComponentDef | undefined,
  scale: number,
): void => {
  const track = utilisationBarBounds(position);
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 0.85 });

  if (state.utilisation > 0) {
    const fill = utilisationFillBounds(position, state.utilisation);
    // Below about a world unit the quad degenerates and Pixi draws a hairline
    // artefact at the left edge, which reads as a node under load when it is
    // not. A sliver of traffic is what the colour and the readout are for.
    if (fill.maxX - fill.minX > 1 && traceRect(graphics, projector, fill)) {
      graphics.fill({ color: STATUS_COLOUR[state.status], alpha: 0.95 });
    }
  }

  // The registry's own number, not one derived from the current load — the
  // whole value of the tick is that it stays put while the fill moves past it.
  const shedAbove = component?.capacity.shedAbove;
  if (shedAbove === undefined || shedAbove <= 0 || shedAbove >= 1) return;

  const markX = track.minX + (track.maxX - track.minX) * shedAbove;
  const top = projector.project({ x: markX, y: track.minY });
  const bottom = projector.project({ x: markX, y: track.maxY });

  graphics
    .moveTo(top.x, top.y)
    .lineTo(bottom.x, bottom.y)
    .stroke({ color: PALETTE.labelDim, width: Math.max(0.8, 1.2 * scale), alpha: 0.85 });
};
const formatLatency = (ms: number): string =>
  ms >= 100 ? `${Math.round(ms)}ms` : `${ms.toFixed(1)}ms`;

/**
 * Worth saying out loud, which is a lower bar than `saturated` and a different
 * question from it. A node can be idle and failing, or full and fine.
 */
const isFailing = (state: NodeState): boolean => state.errorRate >= ERROR_FLOOR;

/**
 * Name and replicas, then utilisation and latency.
 *
 * Those two rather than offered rps, because they are what answer "is this the
 * problem?" — throughput alone is a big number with no opinion about whether it
 * is too big. The rps is one click away in the inspector, next to the
 * derivation that explains it. It also did not fit: the face is 168 world units
 * wide and a third number overflowed it at every zoom.
 *
 * A node with no throughput ceiling shows latency alone. Its utilisation is
 * always zero — there is nothing to be a fraction of — and `0%` beside a client
 * passing 8,000 rps reads as "doing nothing" rather than "not the kind of thing
 * that saturates".
 *
 * A node the solver has not reached shows only its name. Padding the face with
 * `0% · 0.0ms` would claim an answer where there is none, and "no traffic gets
 * here" is worth being able to see.
 */
const captionFor = (drawable: DrawableNode): string => {
  const heading = `${drawable.component?.name ?? drawable.id}  ×${drawable.replicas}`;
  const { state } = drawable;
  if (!state || state.status === "idle") return heading;

  const hasCeiling = (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

  /*
   * Past the floor the second number is the error rate, and latency gives up
   * its slot.
   *
   * Not because latency is less interesting then — because it is misleading.
   * `counterfactual.ts` records the mechanism: a hard-down dependency fails
   * FAST, so its caller's latency collapses to its own service time. Stopping
   * the store on the milestone chain takes the app server from ~80ms to 74.8ms
   * while it starts failing every request. A face reading `11% · 74.8ms` there
   * is the board agreeing with the wrong intuition — that quick and quiet means
   * well — and it was the only thing the face could say, because `status` is
   * driven by utilisation and in-flight work and neither of them moves.
   *
   * A third number was tried and does not fit: 168 world units holds
   * `11% · 74.8ms` and overflows at every zoom with one more.
   */
  const trailing = isFailing(state)
    ? `${formatErrorRate(state.errorRate)} err`
    : formatLatency(state.latencyMs);

  return hasCeiling
    ? `${heading}\n${formatUtilisation(state.utilisation)} · ${trailing}`
    : `${heading}\n${trailing}`;
};

/**
 * Labels, pooled by node id.
 *
 * A `Text` per frame would rebuild a font atlas entry on every pan. These are
 * created once, moved and rescaled per frame, and destroyed only when their
 * node leaves the scene.
 */
export const drawLabels = (
  container: Container,
  pool: Map<string, Text>,
  projector: Projector,
  drawables: DrawableNode[],
): void => {
  const live = new Set(drawables.map((drawable) => drawable.id));

  [...pool.entries()].forEach(([id, text]) => {
    if (live.has(id)) return;
    container.removeChild(text);
    text.destroy();
    pool.delete(id);
  });

  drawables.forEach((drawable) => {
    const caption = captionFor(drawable);
    const existing = pool.get(drawable.id);
    const text =
      existing ??
      new Text({
        text: caption,
        style: {
          fill: PALETTE.label,
          fontFamily: "ui-sans-serif, system-ui",
          fontSize: 16,
          align: "center",
          lineHeight: 19,
        },
      });

    if (!existing) {
      text.anchor.set(0.5);
      container.addChild(text);
      pool.set(drawable.id, text);
    }
    if (text.text !== caption) text.text = caption;

    // Between the stepper on the near edge and the bar on the far one. The
    // caption grew a second line, so it is centred in that band rather than
    // sitting where a single line used to.
    const anchor = projector.project({ x: drawable.position.x, y: drawable.position.y + 8 });
    text.position.set(anchor.x, anchor.y);
    text.scale.set(Math.max(0.35, projector.scaleAt(drawable.position)));
  });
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
