import { type Graphics } from "pixi.js";

import { isFailing } from "@/engine/format";
import { placedNodes } from "@/engine/layout";
import { statusBadgeGroupsFor } from "@/engine/node-badges";
import { STATUS_BADGE_RADIUS, statusBadgeCentre } from "@/engine/node-chrome";
import {
  cardBodyLayout,
  nodeBounds,
  rectCentre,
  stackDepth,
  stackedCardBounds,
  stepperLayout,
  utilisationBarBounds,
  utilisationFillBounds,
  type WorldRect,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { PORT_RADIUS, portAnchors } from "@/engine/port-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { badgeLevelColour, PALETTE, STATUS_COLOUR } from "./palette";

import type { ComponentDef, Finding, NodeState, Scene, SolveResult } from "@/engine/schema";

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
  /** The node under the pointer, if any — brightens its ports. */
  hoveredNode: string | undefined,
  /** True while an edge is being pulled, which is when every port matters. */
  isConnecting: boolean,
  /** The worst finding naming each node. Empty is a design nothing fired on. */
  nodeFindings: ReadonlyMap<string, Finding>,
): void => {
  graphics.clear();

  // Document order, which `drawableNodes` has already fixed. There WAS a second sort
  // here putting open cards last, so a growing body drew over the node below rather
  // than under it. Nothing grows now, and square-on every node shares one depth, so
  // a second ordering pass would only be re-stating the first.
  drawables.forEach(({ id, position, component, state, replicas }) => {
    const selected = selection.has(id);
    // What the node reveals rather than states. The plates are gone, so this is
    // now only about the ports — but hover still matters for them, and selection
    // still counts because a touch pointer has no hover at all.
    const isAddressed = selected || hoveredNode === id;
    const scale = projector.scaleAt(position);
    const status = state?.status;

    const card = nodeBounds(position);

    // The replica stack, behind. Drawn before the card's own fill so the card
    // covers all but the sliver of each that makes it read as depth.
    Array.from({ length: stackDepth(replicas) }, (_, index) => index)
      .reverse()
      .forEach((index) => {
        if (!traceRect(graphics, projector, stackedCardBounds(position, index))) return;

        graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 }).stroke({
          // Dimmer the further back, which is the only cue that says these are
          // behind rather than beside.
          color: PALETTE.nodeStroke,
          width: Math.max(0.6, 1.2 * scale),
          alpha: 0.75 / (index + 1),
        });
      });

    if (traceRect(graphics, projector, card)) {
      graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 });
    }

    // The rule under the count, separating the one editable value from the readings.
    const { divider } = cardBodyLayout(position);
    const ruleFrom = projector.project({ x: divider.minX, y: divider.y });
    const ruleTo = projector.project({ x: divider.maxX, y: divider.y });

    graphics
      .moveTo(ruleFrom.x, ruleFrom.y)
      .lineTo(ruleTo.x, ruleTo.y)
      .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 0.45 });

    // The plates appear under the pointer or on selection, and the count is always there.
    // Selection counts because a touch pointer has no hover at all.
    drawStepper(graphics, projector, position, scale, isAddressed);

    if (state) {
      drawUtilisationBar(graphics, projector, position, state, component, scale);
      drawStatusBadges(
        graphics,
        projector,
        position,
        state,
        component,
        scale,
        nodeFindings.get(id),
      );
    }

    // The outline goes on LAST, so nothing filled inside the card eats its inner
    // half — which shows up as one node in the graph having a thinner edge.
    if (traceRect(graphics, projector, card)) {
      /*
       * Selection wins the outline, because you need to know what you are about to edit
       * more than you need the status colour on that one node — and the meter is still
       * carrying it.
       *
       * FAILING outranks the status colour, which it did not, and the card said so:
       * a client reading `failing` with a red badge below it had a GREEN outline,
       * because `status` is derived from capacity and stays `healthy` when a dependency
       * is rejecting everything. Three surfaces on one node and the largest of them
       * disagreed with the other two.
       */
      const outline = selected
        ? PALETTE.nodeSelected
        : state && isFailing(state)
          ? PALETTE.error
          : status && status !== "idle"
            ? STATUS_COLOUR[status]
            : PALETTE.nodeStroke;

      graphics.stroke({ color: outline, width: Math.max(1, (selected ? 2.6 : 1.7) * scale) });
    }

    if (!component) return;

    // Six bright dots per node were competing with every state channel on the
    // board for attention, and they are only actionable during a drag. Faded at
    // rest, full while you are on the node or already pulling an edge — which is
    // when you need to see every port, not just this node's.
    const portAlpha = isConnecting || isAddressed ? 0.95 : 0.28;

    portAnchors(position, component).forEach((anchor) => {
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
 * The plates that step the replica count, in the first body row.
 *
 * Back in the canvas after a detour through HTML, and back INSIDE the card after a detour
 * through the left margin — `stepperLayout` lists all six placements and why each failed.
 *
 * Revealed rather than permanent, which is a reversal worth being explicit about: this
 * file used to argue the plates had to be always-drawn because "a control nobody can see
 * is a control nobody can hit". That still holds, and it is satisfied differently — the
 * plates are drawn exactly when they are pickable, and `pickAt` gates on the same
 * condition. What was actually wrong before was gating them on a card being OPEN, which
 * is a MODE you had to enter. Hover is not a mode.
 *
 * The count stays put whether or not the plates are showing, so nothing moves under the
 * pointer as it arrives.
 */
const drawStepper = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
  isAddressed: boolean,
): void => {
  const stepper = stepperLayout(position);

  /*
   * The pill first, and always — the count is a reading, not a control, and it has to be
   * legible without the pointer anywhere near it.
   *
   * A rounded rectangle in SCREEN space, because a corner radius is a screen property: a
   * radius in world units would grow with the zoom until the pill was a lozenge.
   */
  const topLeft = projector.project({ x: stepper.pill.minX, y: stepper.pill.maxY });
  const bottomRight = projector.project({ x: stepper.pill.maxX, y: stepper.pill.minY });

  graphics
    .roundRect(
      topLeft.x,
      topLeft.y,
      bottomRight.x - topLeft.x,
      bottomRight.y - topLeft.y,
      Math.max(2, 6 * scale),
    )
    .fill({ color: PALETTE.stepperFill, alpha: 0.9 });

  if (!isAddressed) return;

  ([stepper.minus, stepper.plus] as const).forEach((bounds, index) => {
    if (!traceRect(graphics, projector, bounds)) return;

    // A step lighter than the pill, so the two plates read as controls ON the row rather
    // than as two more pills that happen to be square.
    graphics.fill({ color: PALETTE.nodeHeader, alpha: 0.96 });

    const centre = rectCentre(bounds);
    const arm = (bounds.maxX - bounds.minX) * GLYPH_ARM_RATIO;

    stepperGlyph(centre, arm, index === 0 ? -1 : 1).forEach(([from, to]) => {
      const start = projector.project(from);
      const end = projector.project(to);

      graphics
        .moveTo(start.x, start.y)
        .lineTo(end.x, end.y)
        .stroke({ color: PALETTE.stepperMark, width: Math.max(1, 1.6 * scale), cap: "round" });
    });
  });
};

/**
 * The row of badges under the card: one disc per thing gone wrong.
 *
 * A disc with its glyph knocked out, the treatment the single status badge already had —
 * which is what makes a mark read as a chip rather than as an icon floating on the board.
 * The glyphs are drawn by `board-view` from its own pool, because geometry cannot
 * rasterise an SVG; this draws the discs beneath them.
 *
 * Nothing at all when nothing is wrong, which is the point: a badge on every node in a
 * working design marks none of them.
 */
const drawStatusBadges = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  component: ComponentDef | undefined,
  scale: number,
  finding: Finding | undefined,
): void => {
  const groups = statusBadgeGroupsFor(state, component?.archetype, finding);
  const sizes = groups.map((group) => group.badges.length);

  groups.forEach((group, groupIndex) => {
    // ONE colour for the run, from the level rather than from each mark — that is
    // what makes three reds read as one claim about the node instead of three
    // marks that happen to match.
    const colour = badgeLevelColour(group.level);

    /*
     * Drawn RIGHT to left, so the leftmost disc ends up on top.
     *
     * Order is z-order in a single `Graphics`, and the natural loop put the last
     * mark over the first — which reads as the run being stacked backwards, away
     * from where the eye enters it. Reversed, the group fans out to the right
     * from the mark that leads it, and the leading mark is the one whose glyph is
     * never clipped.
     *
     * The glyphs need no equivalent: the overlap is bounded so their shapes never
     * touch, which is what `STATUS_BADGE_GLYPH_RATIO` is doing beside the spacing.
     */
    group.badges.forEach((_, offset) => {
      const indexInGroup = group.badges.length - 1 - offset;
      const centre = projector.project(
        statusBadgeCentre(position, sizes, groupIndex, indexInGroup),
      );

      graphics
        .circle(centre.x, centre.y, Math.max(3, STATUS_BADGE_RADIUS * scale))
        .fill({ color: colour, alpha: 0.95 })
        .stroke({ color: PALETTE.field, width: Math.max(0.8, 1.4 * scale), alpha: 0.9 });
    });
  });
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

  // One track, no frame and no cells. The battery layout is recorded in
  // `node-geometry` along with why it came out: a chunky bar already carrying its
  // own reading and a `shedAbove` tick had no room left for dividers as well.
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

  const filled = utilisationFillBounds(position, state.utilisation);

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
