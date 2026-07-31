import { type Container, type Graphics, Text } from "pixi.js";

import { edgeAnchorPoint, edgeControlPoint } from "@/engine/edge-geometry";
import { resolvePositions } from "@/engine/layout";
import {
  nodeBounds,
  PORT_RADIUS,
  portAnchors,
  rectCentre,
  stepperBounds,
  type WorldRect,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { ComponentDef, Scene as SceneDocument } from "@/engine/schema";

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
}

/**
 * Far to near, so a nearer node overdraws the one behind it — the same order
 * `pickAt` resolves overlaps in. If the two disagreed, clicking the node you
 * can see would hit the one hidden behind it.
 */
export const drawableNodes = (
  scene: SceneDocument,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
): DrawableNode[] => {
  const positions = resolvePositions(scene);

  return scene.nodes
    .flatMap((node) => {
      const position = positions.get(node.id);
      if (!position) return [];
      return [
        {
          id: node.id,
          position,
          component: components.get(node.component),
          replicas: node.replicas,
          depth: projector.depthAt(position),
        },
      ];
    })
    .filter((entry) => entry.depth > 0)
    .sort((left, right) => right.depth - left.depth);
};

export const drawNodes = (
  graphics: Graphics,
  projector: Projector,
  drawables: DrawableNode[],
  selection: ReadonlySet<string>,
): void => {
  graphics.clear();

  drawables.forEach(({ id, position, component }) => {
    const selected = selection.has(id);
    const scale = projector.scaleAt(position);

    if (traceRect(graphics, projector, nodeBounds(position))) {
      graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 }).stroke({
        color: selected ? PALETTE.nodeSelected : PALETTE.nodeStroke,
        width: Math.max(1, (selected ? 2.6 : 1.4) * scale),
      });
    }

    // The stepper, as two plates with a bar and a cross on them. Drawn as
    // geometry rather than glyphs so it scales with the board instead of
    // floating at a fixed size over a receding surface.
    ([-1, 1] as const).forEach((delta) => {
      const bounds = stepperBounds(position, delta);
      if (!traceRect(graphics, projector, bounds)) return;

      graphics
        .fill({ color: PALETTE.stepperFill, alpha: 0.9 })
        .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, 1 * scale) });

      const centre = rectCentre(bounds);
      const arm = (bounds.maxX - bounds.minX) * 0.28;
      const strokes: [Point, Point][] = [
        [
          { x: centre.x - arm, y: centre.y },
          { x: centre.x + arm, y: centre.y },
        ],
        ...(delta === 1
          ? ([
              [
                { x: centre.x, y: centre.y - arm },
                { x: centre.x, y: centre.y + arm },
              ],
            ] as [Point, Point][])
          : []),
      ];

      strokes.forEach(([from, to]) => {
        const a = projector.project(from);
        const b = projector.project(to);
        graphics
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ color: PALETTE.stepperMark, width: Math.max(1, 1.8 * scale), cap: "round" });
      });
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
  scene: SceneDocument,
  byId: Map<string, DrawableNode>,
  selected: ReadonlySet<string>,
): void => {
  graphics.clear();

  scene.edges.forEach((edge) => {
    const from = byId.get(edge.from.node);
    const to = byId.get(edge.to.node);
    if (!from || !to) return;

    const start = edgeAnchorPoint(from.position, from.component, "out", edge.from.port);
    const end = edgeAnchorPoint(to.position, to.component, "in", edge.to.port);
    const bow = edgeControlPoint(start, end);

    const a = projector.project(start);
    const control = projector.project(bow);
    const b = projector.project(end);
    const isSelected = selected.has(edge.id);
    const width = Math.max(1, (isSelected ? 3.4 : 2) * projector.scaleAt(bow));
    const colour = isSelected ? PALETTE.nodeSelected : PALETTE.edge;

    graphics
      .moveTo(a.x, a.y)
      .quadraticCurveTo(control.x, control.y, b.x, b.y)
      .stroke({ color: colour, width, alpha: 0.9, cap: "round" });

    // Arrowhead in screen space, aimed along the curve's final tangent, which
    // for a quadratic is the control-to-end direction.
    const angle = Math.atan2(b.y - control.y, b.x - control.x);
    const size = Math.max(6, 9 * projector.scaleAt(end));
    const wing = 2.5;

    graphics
      .moveTo(b.x, b.y)
      .lineTo(
        b.x - size * Math.cos(angle - Math.PI / wing),
        b.y - size * Math.sin(angle - Math.PI / wing),
      )
      .lineTo(
        b.x - size * Math.cos(angle + Math.PI / wing),
        b.y - size * Math.sin(angle + Math.PI / wing),
      )
      .closePath()
      .fill({ color: colour, alpha: 0.95 });
  });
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
    const caption = `${drawable.component?.name ?? drawable.id}  ×${drawable.replicas}`;
    const existing = pool.get(drawable.id);
    const text =
      existing ??
      new Text({
        text: caption,
        style: { fill: PALETTE.label, fontFamily: "ui-sans-serif, system-ui", fontSize: 16 },
      });

    if (!existing) {
      text.anchor.set(0.5);
      container.addChild(text);
      pool.set(drawable.id, text);
    }
    if (text.text !== caption) text.text = caption;

    // Seated slightly toward the far edge so the stepper on the near edge stays
    // clear of it.
    const anchor = projector.project({ x: drawable.position.x, y: drawable.position.y + 14 });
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
