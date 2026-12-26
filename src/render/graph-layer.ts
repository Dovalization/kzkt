import { getEdge, getNode } from "kzkt/design/lookup";
import { findUnsettledNodes, type Unsettled } from "kzkt/simulation/unsettled-nodes";
import { Container, Graphics } from "pixi.js";

import { type DetailTier } from "@/board/detail-tier";
import { buildEdgePath } from "@/board/edge-geometry";
import { buildPlacedNodes } from "@/board/layout";
import { getNominalRps } from "@/board/node-figures";
import { getStackCount, getStackedCardBounds, offersReplicaStepper } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { getTargetScale } from "@/board/pointer-targets";
import { DOT_RADIUS } from "@/board/port-geometry";
import { type Point, type Projector, type WorldRect } from "@/board/projection";

import { easeOutBack, easeOutCubic } from "./animation/easing";
import { type FooterFrame } from "./animation/footer-ease";
import { renderCard, traceRect } from "./node-card";
import { PALETTE } from "./theme";

import type { Design, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState, SolveResult } from "kzkt/simulation/output";

export interface PendingConnection {
  /** The card the drag came out of, which goes on offering its dots. */
  fromNodeId: string;
  pinnedEndPoint: Point;
  /** The side it was pulled from, which the finished edge will fix. */
  fromSide: EdgeSide;
  /** The edge being re-pointed, when one is. Its own fixed port stays a dot; other fixed ports are withheld. */
  heldEdgeId?: string;
  /** WORLD, not screen — the line is routed the way a real edge is routed. */
  heldEndPoint: Point;
  /**
   * The route it would take, resolved against the design it would land in.
   */
  path?: readonly Point[];
  /**
   * The side it will arrive by, when the loose end is on an anchor.
   */
  toSide?: EdgeSide;
}

export interface RenderableNode {
  id: string;
  position: Point;
  /**
   * The node's own name, when it has one. Carried separately from `component`
   * rather than resolved here, because the fallback is a display decision and
   * this module hands the renderer facts.
   */
  label: string | undefined;
  component: ComponentDefinition | undefined;
  /**
   * The fleet that RAN, which is the declared count unless a policy grew it.
   * See `NodeState.replicas`.
   */
  replicas: number;
  /**
   * The nominal capacity of that fleet: its replicas times the rate the node
   * states, its own setting over the registry's. `0` where the component states
   * no rate, or takes it from its concurrency.
   */
  nominalRps: number;
  /**
   * Whether that count is a reading rather than the design's own number.
   *
   * The card offers a stepper on exactly one row, and on an autoscaled node the
   * number it shows is not the number a stepper would move — the floor is, and
   * the floor is not on the card. So the control goes and the count stays.
   */
  autoscales: boolean;
  /** The solver's answer for this node, absent before the first solve. */
  state: NodeState | undefined;
  /** The node a full pool waits on, which the card names. */
  waitedOn?: Pick<RenderableNode, "id" | "label" | "component">;
  /** On a loop whose load never settles, or waiting on one. */
  unsettled?: Unsettled;
}

export const buildRenderableNodes = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution?: SolveResult,
): RenderableNode[] => {
  const unsettledNodes = findUnsettledNodes(design.edges, solution?.findings ?? []);
  return buildPlacedNodes(design).map(({ node, position }) => {
    const state = solution?.nodes[node.id];
    const unsettled = unsettledNodes.get(node.id);
    const waitedOnEdge =
      state?.waitedOnEdgeId === undefined ? undefined : getEdge(design, state.waitedOnEdgeId);
    const waitedOn = waitedOnEdge && getNode(design, waitedOnEdge.to.nodeId);
    const component = components.get(node.componentId);
    // The SETTLED count, so a card never shows four while the solver ran
    // forty-eight. Falls back to the declared one before a solve exists.
    const replicas = state?.replicas ?? node.replicas;
    const nominalRps = component ? getNominalRps(node, component, replicas) : 0;

    return {
      id: node.id,
      position,
      label: node.label,
      component,
      replicas,
      nominalRps,
      autoscales: node.autoscale !== undefined,
      state,
      ...(unsettled ? { unsettled } : {}),
      ...(waitedOn
        ? {
            waitedOn: {
              id: waitedOn.id,
              label: waitedOn.label,
              component: components.get(waitedOn.componentId),
            },
          }
        : {}),
    };
  });
};

/**
 * A node's own slice of the scene graph: its card, and above the card every
 * icon and label drawn on that card.
 *
 * The card is child zero and stays there: it is built with the container, and
 * every icon and label is appended after it by a pool of its own. That is what
 * keeps a badge's glyph on top of the disc this file drew under it.
 */
export interface NodeStage {
  container: Container;
  card: Graphics;
}

const buildStage = (): NodeStage => {
  const container = new Container();
  const card = new Graphics();
  container.addChild(card);

  return { container, card };
};

/**
 * A stage per node, pooled by id and ordered back to front.
 */
export const renderNodes = (
  container: Container,
  stages: Map<string, NodeStage>,
  projector: Projector,
  renderables: RenderableNode[],
  selectedNodeIds: ReadonlySet<string>,
  /** The node under the pointer, if any — brightens its ports. */
  hoveredNodeId: string | undefined,
  /** The node whose name in the frame has the pointer or the focus. */
  linkedNodeId: string | undefined,
  nodeFindings: ReadonlyMap<string, Finding>,
  /** How much a card says at this zoom. `shape` keeps only what survives being small. */
  tier: DetailTier,
  footer: Pick<FooterFrame, "getDrop" | "getOpening">,
): void => {
  const live = new Set(renderables.map((renderable) => renderable.id));

  [...stages.entries()].forEach(([id, stage]) => {
    if (live.has(id)) return;
    // Children deliberately NOT destroyed along with it: the icons and labels on
    // this card belong to pools of their own, which evict them in the same frame.
    // `destroy` detaches from its parent either way, so the passes can run in any
    // order without one of them reaching into a dead container.
    stage.container.destroy();
    stages.delete(id);
  });

  renderables.forEach((renderable, index) => {
    const existing = stages.get(renderable.id);
    const stage = existing ?? buildStage();

    if (!existing) {
      container.addChild(stage.container);
      stages.set(renderable.id, stage);
    }

    // Compared against whatever is already at this index rather than searched
    // for, so a board nobody has restacked pays one comparison per node and no
    // scene-graph write at all.
    if (container.children[index] !== stage.container) {
      container.setChildIndex(stage.container, index);
    }

    const selected = selectedNodeIds.has(renderable.id);

    renderCard(stage.card, projector, renderable, {
      selected,
      isLinked: linkedNodeId === renderable.id,
      // Selection counts as well as hover, because a touch pointer has no hover
      // at all and the plates would be unreachable on a tablet without it.
      isStepperShown:
        (selected || hoveredNodeId === renderable.id) &&
        offersReplicaStepper(renderable.component, renderable.autoscales),
      finding: nodeFindings.get(renderable.id),
      tier,
      footerDrop: footer.getDrop(renderable.id),
      footerOpening: footer.getOpening(renderable.id),
    });
  });
};

/**
 * A single dot, named by the card it is on and the side it sits.
 *
 * A side is enough to name one, because a card only offers this at REST — and
 * at rest it draws one dot per side. With a line in the air a side can carry
 * several slots and a side would name none of them in particular, which is one
 * of the reasons the treatment does not run then. `board-view`.
 */
export interface HoveredPort {
  nodeId: string;
  side: EdgeSide;
}

/** One card's worth of what `renderPortDots` needs — see `CardContext` for why. */
export interface PortDots {
  position: Point;
  /** The sides it offers a drag from — see `buildCandidatePorts`. */
  candidates: readonly { side: EdgeSide; point: Point }[];
  /**
   * How addressed each candidate is, 0 to 1, eased — keyed by its INDEX in
   * `candidates`. Empty for a card with no dot addressed.
   *
   * By index rather than by side, because a side is not a dot. While an edge is
   * in the air a card offers `buildCandidatePortPoints` — one per edge already on that
   * side, plus one for the new one — so "left" can be two dots, and keying by
   * side lit up both of them as though either would take the drop.
   */
  dotFocus: ReadonlyMap<number, number>;
  /** How far the dots have faded IN, 0 to 1 — see `PORT_APPEAR_MS`. */
  appearanceShare: number;
}

/**
 * Every card's port dots, in one pass ABOVE the cards.
 *
 * **They used to be drawn by the card itself, and the card's own text went over
 * them.** A node's figures are pooled `Text` objects added to the same stage
 * after its `Graphics`, so a dot on the bottom edge came out from under
 * "2.0k / 30k rps" looking half transparent — which is exactly what it was, and
 * no amount of alpha would have fixed it. Their own layer is the fix, and it is
 * the same one the grow chevron already needed for the same reason.
 */
export const renderPortDots = (
  graphics: Graphics,
  projector: Projector,
  cards: readonly PortDots[],
): void => {
  graphics.clear();

  cards.forEach(({ position, candidates, dotFocus, appearanceShare }) => {
    const scale = projector.getScaleAt(position);
    /*
     * How far ANY dot has come forward, which is what the others recede against.
     */
    const attention = Math.max(0, ...candidates.map((_, index) => dotFocus.get(index) ?? 0));
    const arriving = easeOutCubic(appearanceShare);

    candidates.forEach((candidate, index) => {
      const centre = projector.project(candidate.point);
      const focus = dotFocus.get(index) ?? 0;
      const lerp = (from: number, to: number, at: number) => from + (to - from) * at;

      graphics
        .circle(
          centre.x,
          centre.y,
          // `easeOutBack` overshoots, which is what makes the addressed one read
          // as popping forward rather than inflating. Size only — `easing.ts`.
          // Scaled by `arriving` as well, so a dot grows in rather than blinking.
          Math.max(
            1,
            DOT_RADIUS *
              getTargetScale() *
              scale *
              lerp(1, DOT_HOVER_GROWTH, easeOutBack(focus)) *
              arriving,
          ),
        )
        .fill({
          color: PALETTE.portOut,
          /*
           * Two steps, because the addressed dot is not merely un-dimmed.
           *
           * Cubic rather than back on both: an overshoot here is an alpha above 1.
           */
          alpha:
            lerp(
              lerp(DOT_ALPHA, DOT_DIMMED_ALPHA, easeOutCubic(attention)),
              DOT_FOCUSED_ALPHA,
              easeOutCubic(focus),
            ) * arriving,
        });
    });
  });
};

export const DOT_HOVER_GROWTH = 2;

/**
 * What the other dots fade to while one is addressed.
 */
const DOT_DIMMED_ALPHA = 0.55;

/** What a dot draws at when nothing on its card is addressed. */
const DOT_ALPHA = 0.95;

/** And what the addressed one draws at — the only mark on the card at full. */
const DOT_FOCUSED_ALPHA = 1;

/**
 * The bracket's weave, in SCREEN pixels.
 */
const SELECTION_BOUNDS_DASH = { length: 7, gap: 6 };

/**
 * One side of the bracket, dashed from its own start.
 *
 * Per side rather than once round the perimeter, so every corner begins with a
 * mark. Carrying a phase round the loop instead would land a GAP on a corner
 * whenever the sides did not divide evenly, and a rectangle with a missing
 * corner reads as a rendering fault rather than as a dashed line.
 *
 */
const renderDashSide = (graphics: Graphics, from: Point, to: Point): void => {
  const spanX = to.x - from.x;
  const spanY = to.y - from.y;
  const length = Math.hypot(spanX, spanY);
  if (length < 1) return;

  const period = SELECTION_BOUNDS_DASH.length + SELECTION_BOUNDS_DASH.gap;
  const marks = Math.max(1, Math.round(length / period));
  const markFraction = SELECTION_BOUNDS_DASH.length / period / marks;

  Array.from({ length: marks }, (_, index) => index / marks).forEach((start) => {
    const end = start + markFraction;
    graphics
      .moveTo(from.x + spanX * start, from.y + spanY * start)
      .lineTo(from.x + spanX * end, from.y + spanY * end);
  });
};

/**
 * The bracket round a multi-node selection: one dashed rectangle, and nothing else.
 *
 * DASHED is the whole of the visual language, and it is carrying three
 * distinctions at once. It is not the GRID, which is solid and runs edge to edge.
 * It is not a GROUP's panel, which is solid, rounded, filled and drawn behind its
 * members. And it is not the MARQUEE, which is a screen rectangle with a faint
 * fill in its own colour. A broken line says transient in a way no amount of
 * tuning a solid one does — which is what a selection is, against three
 * neighbours that are all permanent.
 *
 * NO FILL. This is drawn above the cards it surrounds — it has to be, or an
 * overlapping node would hide the side that crosses it — and any fill up there
 * tints every node inside the selection.
 *
 */
const renderSelectionBounds = (
  graphics: Graphics,
  projector: Projector,
  bounds: WorldRect,
): void => {
  const corners = [
    { x: bounds.minX, y: bounds.maxY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.minX, y: bounds.minY },
  ].map((corner) => projector.project(corner));

  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length];
    if (to) renderDashSide(graphics, from, to);
  });

  // Butt caps, so a mark is the length it says it is. Round ones add half a
  // width at each end, which at this size closes the gaps back up.
  graphics.stroke({ color: PALETTE.nodeSelected, width: 1.5, alpha: 0.85, cap: "butt" });
};

/**
 * The pending edge's weight and fade.
 *
 * **Deliberately NOT `edge-layer`'s `EDGE_WIDTH.min`.** That is the bottom of a
 * rate ramp, and a pending edge carries no rate at all — so `min` is not the
 * honest answer to "how thick", it is an answer to a question nobody asked. A
 * carrying edge on a live board sits around 4.8, and a hairline beside those
 * reads as a different kind of mark rather than as the edge it is about to be.
 * What the weight says here is "a connection will be here", not "this much
 * traffic", so it is picked to sit among them.
 *
 * The alpha matches the ghost card's, so the node and the edge that will reach
 * it fade as one.
 */
const PENDING_EDGE_WIDTH = 4;
const PENDING_ALPHA = 0.5;

/** How tightly a pending edge turns, in screen pixels. */
const CORNER_RADIUS_PX = 10;

/**
 * A polyline with its corners rounded, as a path on `graphics`.
 *
 * The radius is CLAMPED to half the shorter of the two segments meeting at each
 * corner. Without that, a short segment between two turns would have both arcs
 * eat past its middle and the path would double back on itself — which on this
 * board is not hypothetical: `buildEdgePath` emits a stub of `ORTHOGONAL_STUB` at
 * each end, and a node dropped close to its source makes exactly that shape.
 */
const traceRounded = (graphics: Graphics, points: readonly Point[], radius: number): void => {
  const [first] = points;
  const last = points[points.length - 1];
  if (!first || !last) return;

  graphics.moveTo(first.x, first.y);

  // Every interior point is a corner; the two ends are not.
  points.slice(1, -1).forEach((corner, offset) => {
    const previous = points[offset];
    const next = points[offset + 2];
    if (!previous || !next) return;

    const before = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const after = Math.hypot(next.x - corner.x, next.y - corner.y);
    graphics.arcTo(corner.x, corner.y, next.x, next.y, Math.min(radius, before / 2, after / 2));
  });

  graphics.lineTo(last.x, last.y);
};

/**
 * Which side a loose end arrives on, while there is no node to ask.
 *
 * A real edge takes both sides from `buildCandidatePorts`, which needs a target —
 * and the whole point of this line is that there is not one yet. The dominant
 * axis is the best available guess and it is the one a user would make: an end
 * dragged out to the right arrives on a left edge, one dragged upward arrives on
 * a bottom.
 */
const getArrivingSide = (from: Point, to: Point): EdgeSide => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "left" : "right";
  return dy >= 0 ? "bottom" : "top";
};

/** Screen space, so it stays a rectangle while everything under it does not. */
export const renderOverlay = (
  graphics: Graphics,
  projector: Projector,
  rect: ScreenRect | undefined,
  pending: PendingConnection | undefined,
  /** A multi-node selection's region, in WORLD space — it moves with the board. */
  selectionBounds: WorldRect | null,
): void => {
  graphics.clear();

  if (selectionBounds) renderSelectionBounds(graphics, projector, selectionBounds);

  if (rect) {
    graphics
      .rect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY)
      .fill({ color: PALETTE.marquee, alpha: 0.08 })
      .stroke({ color: PALETTE.marquee, width: 1, alpha: 0.7 });
  }

  if (!pending) return;

  /*
   * Routed by `buildEdgePath`, the same function every committed edge is drawn with.
   */
  const path = (
    pending.path ??
    buildEdgePath(pending.pinnedEndPoint, pending.heldEndPoint, {
      fromSide: pending.fromSide,
      toSide: pending.toSide ?? getArrivingSide(pending.pinnedEndPoint, pending.heldEndPoint),
    })
  ).map((point) => projector.project(point));

  const [head] = path;
  if (!head) return;

  /*
   * The weight a placed edge has, in the colour one does not.
   *
   * The COLOUR is what says it is not real. Grey rather than the canvas blue,
   * at the alpha the ghost node carries, so the pair reads as one unplaced
   * thing rather than as a live edge reaching for a faint box.
   */
  /*
   * SOLID, where a live edge is a moving dash train.
   *
   * The elbows are rounded by the PATH, not by the stroke's join. A join only
   * softens the outer side of a corner and leaves the inner one square, which
   * is what made this read as a right angle beside edges that visibly curve —
   * a live edge looks round because its dash train walks the corner in short
   * round-capped segments, and a solid line has to earn it geometrically.
   */
  const width = Math.max(1.5, PENDING_EDGE_WIDTH * projector.getScaleAt(pending.heldEndPoint));

  traceRounded(graphics, path, CORNER_RADIUS_PX);
  graphics.stroke({
    color: PALETTE.labelDim,
    width,
    alpha: PENDING_ALPHA,
    cap: "round",
    join: "round",
  });

  const tip = projector.project(pending.heldEndPoint);
  graphics.circle(tip.x, tip.y, 4).fill({ color: PALETTE.labelDim, alpha: PENDING_ALPHA });
};

/**
 * The ghost cards behind a replicated node, on their own layer.
 *
 * **Behind the edges, where the card in front of them is not.** Drawn with the
 * card, the stack covered any line that reached a node with more than one
 * replica — and it extends 12 world units past the card's own right and bottom
 * edges (`getStackedCardBounds`), which is exactly where anchors now sit. An edge
 * disappearing under a decoration that means "there are four of these" reads as
 * a broken edge.
 */
export const renderReplicaStacks = (
  graphics: Graphics,
  projector: Projector,
  renderables: RenderableNode[],
  getFooterDrop: (nodeId: string) => number,
): void => {
  graphics.clear();

  renderables.forEach(({ id, position, replicas }) => {
    const scale = projector.getScaleAt(position);

    Array.from({ length: getStackCount(replicas) }, (_, index) => index)
      .reverse()
      .forEach((index) => {
        const stacked = getStackedCardBounds(position, index);
        const drawn = { ...stacked, minY: stacked.minY - getFooterDrop(id) };
        if (!traceRect(graphics, projector, drawn)) return;

        graphics.fill({ color: PALETTE.nodeFill, alpha: 0.94 }).stroke({
          // Dimmer the further back, which is the only cue that says these are
          // behind rather than beside.
          color: PALETTE.nodeStroke,
          width: Math.max(0.6, 1.2 * scale),
          alpha: 0.75 / (index + 1),
        });
      });
  });
};
