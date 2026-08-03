import { type Container, type Graphics, Text } from "pixi.js";

import { edgeAnchorPoint, edgeControlPoint } from "@/engine/edge-geometry";
import { ERROR_FLOOR, formatUtilisation } from "@/engine/format";
import { placedNodes } from "@/engine/layout";
import {
  errorBarBounds,
  errorFillBounds,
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

import { dashSpeed, strokeFlowDashes } from "./flow-dashes";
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
      drawErrorBar(graphics, projector, position, state);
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

/**
 * The error bar, drawn only when there is something to say.
 *
 * Absent below the floor rather than an empty track, because every healthy node
 * would otherwise carry a permanent second meter reading zero — and the node
 * face is 168 world units with two lines of text already on it. Present, it is
 * unmissable; absent, it costs nothing.
 *
 * The track draws with the fill so the fill has a reference. A red strip at 60%
 * of nothing is indistinguishable from one at 100%.
 */
const drawErrorBar = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
): void => {
  if (state.errorRate < ERROR_FLOOR) return;

  const track = errorBarBounds(position);
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 0.85 });

  const fill = errorFillBounds(position, state.errorRate);
  // Same hairline guard as the utilisation fill: below a world unit the quad
  // degenerates and Pixi draws an artefact at the left edge.
  if (fill.maxX - fill.minX > 1 && traceRect(graphics, projector, fill)) {
    graphics.fill({ color: PALETTE.error, alpha: 0.95 });
  }
};

/**
 * Edges as curves, bowed toward the viewer.
 *
 * A straight line between two nodes on a pitched plane reads as a line *on*
 * the plane, which is right — but two edges between the same pair then sit on
 * top of each other. The bow is what separates them, and it also gives the
 * arrowhead somewhere unambiguous to point.
 */
export const drawEdges = (
  graphics: Graphics,
  projector: Projector,
  scene: Scene,
  byId: Map<string, DrawableNode>,
  selected: ReadonlySet<string>,
  solution?: SolveResult,
  elapsedSeconds = 0,
): void => {
  graphics.clear();

  scene.edges.forEach((edge) => {
    const from = byId.get(edge.from.node);
    const to = byId.get(edge.to.node);
    if (!from || !to) return;

    const start = edgeAnchorPoint(from.position, from.component, "out", edge.from.port);
    const end = edgeAnchorPoint(to.position, to.component, "in", edge.to.port);
    const bow = edgeControlPoint(start, end);

    const startScreen = projector.project(start);
    const control = projector.project(bow);
    const endScreen = projector.project(end);
    const isSelected = selected.has(edge.id);
    const width = Math.max(1, (isSelected ? 3.4 : 2) * projector.scaleAt(bow));
    const colour = isSelected ? PALETTE.nodeSelected : PALETTE.edge;
    const state = solution?.edges[edge.id];

    // The line always draws; the dashes ride on top of it. A carrying edge that
    // rendered as dashes alone would flicker in and out of existence as the
    // gaps passed under it, and an edge is a fact about the design whether or
    // not anything is flowing down it.
    graphics
      .moveTo(startScreen.x, startScreen.y)
      .quadraticCurveTo(control.x, control.y, endScreen.x, endScreen.y)
      .stroke({ color: colour, width, alpha: state ? 0.45 : 0.9, cap: "round" });

    if (state && state.attemptedRps > 0) {
      strokeFlowDashes(graphics, [startScreen, control, endScreen], {
        phase: elapsedSeconds * dashSpeed(state),
        color: colour,
        width: width * 1.35,
      });
    }

    drawArrowhead(graphics, {
      tip: endScreen,
      // The curve's final tangent, which for a quadratic is control-to-end.
      towards: control,
      size: Math.max(6, ARROWHEAD_SIZE * projector.scaleAt(end)),
      colour,
    });
  });
};

const ARROWHEAD_SIZE = 9;

/** Half-angle between the shaft and each barb. `π / 2.5` is 72°. */
const ARROWHEAD_SPREAD = Math.PI / 2.5;

interface Arrowhead {
  tip: Point;
  /** A point the arrow is coming FROM; only the direction to `tip` is used. */
  towards: Point;
  size: number;
  colour: number;
}

/** Screen space, so it keeps its shape wherever on the plane the edge lands. */
const drawArrowhead = (graphics: Graphics, { tip, towards, size, colour }: Arrowhead): void => {
  const angle = Math.atan2(tip.y - towards.y, tip.x - towards.x);
  const barb = (spread: number): Point => ({
    x: tip.x - size * Math.cos(angle + spread),
    y: tip.y - size * Math.sin(angle + spread),
  });

  const left = barb(-ARROWHEAD_SPREAD);
  const right = barb(ARROWHEAD_SPREAD);

  graphics
    .moveTo(tip.x, tip.y)
    .lineTo(left.x, left.y)
    .lineTo(right.x, right.y)
    .closePath()
    .fill({ color: colour, alpha: 0.95 });
};

const formatLatency = (ms: number): string =>
  ms >= 100 ? `${Math.round(ms)}ms` : `${ms.toFixed(1)}ms`;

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

  const latency = formatLatency(state.latencyMs);
  const hasCeiling = (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

  return hasCeiling
    ? `${heading}\n${formatUtilisation(state.utilisation)} · ${latency}`
    : `${heading}\n${latency}`;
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
