import { type Graphics } from "pixi.js";

import { edgeAnchorPoint, edgeControlPoint } from "@/engine/edge-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { dashSpeed, strokeFlowDashes } from "./flow-dashes";
import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { Scene, SolveResult } from "@/engine/schema";

/**
 * Edges, their flow and their arrowheads.
 *
 * Split from `graph-layer` at the 500-line budget, along the seam that was
 * already there: nodes are quads traced on the ground plane and edges are
 * curves bowed off it, and the two share no drawing primitive — `traceRect`
 * belongs to one and the quadratic sampling to the other.
 */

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
