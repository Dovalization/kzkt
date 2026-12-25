import { showsFigures } from "@/board/detail-tier";
import { buildStatusBadgeGroups, toBadgeGroupCounts } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import { getDrawnCardBounds, getStatusBadgeCentre, STATUS_BADGE_RADIUS } from "@/board/node-frame";
import {
  buildCardBodyLayout,
  buildStepperLayout,
  CREST,
  getCardBounds,
  getCardHeaderBounds,
  getCrestCentre,
  getCrestChordHalfWidth,
  getRectCentre,
  getUtilisationBarBounds,
  getUtilisationFillBounds,
} from "@/board/node-geometry";
import { BADGE_LEVEL_COLOUR, CATEGORY_COLOUR } from "@/shared/lib/colours";

import { getCardStatusColour, getThemeColour, PALETTE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { DetailTier } from "@/board/detail-tier";
import type { Point, Projector } from "@/board/projection";
import type { WorldRect } from "@/board/projection";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState } from "kzkt/simulation/output";
import type { Graphics } from "pixi.js";

/**
 * The face: everything drawn INSIDE a node's card, plus the crest that leaves it.
 */
/** A world rect as a closed screen path, or false if it cannot be projected. */
type Line = readonly [Point, Point];

/** A world-space rectangle as a closed screen path. Every face part is one. */
export const traceRect = (graphics: Graphics, projector: Projector, rect: WorldRect): boolean => {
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

/** What a card wears beyond its own figures, decided once per node per frame. */
interface CardContext {
  selected: boolean;
  /** A name in the frame for this node has the pointer or the focus. */
  isLinked?: boolean;
  /**
   * Addressed AND running a fixed fleet, which is when the count on the card is
   * the number a stepper would move. `picking.ts` gates on the same condition —
   * a plate nobody can see must not be hittable either.
   */
  isStepperShown: boolean;
  /** The worst finding naming this node, or nothing on a design it never fired on. */
  finding: Finding | undefined;
  /**
   * What this zoom permits the card to say.
   */
  tier: DetailTier;
  /** How far the card's bottom has grown over its footer, in world units. */
  footerDrop: number;
  /** How far the footer is open, 0 to 1. The badges fade in and out on it. */
  footerOpening: number;
}

/** How far outside the card the ring of a linked node stands, in screen pixels. */
const LINKED_RING_GAP_PX = 6;

/**
 * A ring outside the card in the canvas cyan, over a soft glow. It is drawn first, so the crest
 * and a card in front of this one go over it, as they go over the outline.
 */
const renderLinkedRing = (
  graphics: Graphics,
  projector: Projector,
  card: WorldRect,
  scale: number,
): void => {
  const gap = LINKED_RING_GAP_PX / Math.max(scale, Number.EPSILON);
  const ring = {
    minX: card.minX - gap,
    maxX: card.maxX + gap,
    minY: card.minY - gap,
    maxY: card.maxY + gap,
  };
  if (!traceRect(graphics, projector, ring)) return;

  graphics.stroke({ color: PALETTE.nodeSelected, width: 8, alpha: 0.18 });
  traceRect(graphics, projector, ring);
  graphics.stroke({ color: PALETTE.nodeSelected, width: 2 });
};

/**
 * A stage per node, pooled by id and ordered back to front.
 */
export const renderCard = (
  graphics: Graphics,
  projector: Projector,
  { position, component, state, nominalRps, unsettled }: RenderableNode,
  { selected, isLinked, isStepperShown, finding, tier, footerDrop, footerOpening }: CardContext,
): void => {
  graphics.clear();

  const scale = projector.getScaleAt(position);

  const card = getDrawnCardBounds(position, footerDrop);

  if (isLinked) renderLinkedRing(graphics, projector, card, scale);

  // The replica stack is NOT drawn here. It belongs behind the edges — see
  // `renderReplicaStacks` — so a line entering a busy node passes over the
  // ghosts and under the card that is actually the node.

  if (traceRect(graphics, projector, card)) {
    graphics.fill({ color: PALETTE.nodeFill, alpha: 1 });
  }

  /*
   * The title strip, under the crest and behind the name.
   */
  if (traceRect(graphics, projector, getCardHeaderBounds(position))) {
    graphics.fill({ color: PALETTE.nodeHeader, alpha: 1 });
  }

  /*
   * The rule under the count, separating the one editable value from the
   * readings — and the stepper pill that holds the count itself.
   *
   * Selection counts alongside hover because a touch pointer has no hover at all.
   */
  if (showsFigures(tier) && component?.fixedReplicas !== true) {
    const { divider } = buildCardBodyLayout(position);
    const toRule = projector.project({ x: divider.minX, y: divider.y });
    const ruleTo = projector.project({ x: divider.maxX, y: divider.y });

    graphics
      .moveTo(toRule.x, toRule.y)
      .lineTo(ruleTo.x, ruleTo.y)
      .stroke({ color: PALETTE.nodeStroke, width: Math.max(0.6, scale), alpha: 0.45 });

    renderStepper(graphics, projector, position, scale, isStepperShown);
  }

  if (state) {
    renderUtilisationBar(graphics, projector, position, state, component, nominalRps, scale);
    // At every tier: at `shape` a badge is a plain disc, and its colour still reads.
    if (footerOpening > 0) {
      renderStatusBadges(graphics, projector, position, state, scale, finding, footerOpening);
    }
  }

  /*
   * Selection wins the outline, because you need to know what you are about to edit
   * more than you need the status colour on that one node — and the meter is still
   * carrying it.
   *
   * Otherwise the outline, the crest ring and the status word are ONE colour, the one
   * `getCardStatusColour` reads off the row that writes the status. `failing` is such a
   * row too: a node can be `healthy` by capacity and failing because a dependency rejects
   * everything, and then the card must not read green.
   */
  const bodyRows = state
    ? buildBodyRows(state, component?.archetype, {
        shedAbove: component?.baseline.shedAbove,
        hasFixedReplicas: component?.fixedReplicas,
        unsettled,
      })
    : [];
  const statusColour = getCardStatusColour(bodyRows);
  const edge = {
    colour: selected ? PALETTE.nodeSelected : (statusColour ?? PALETTE.nodeStroke),
    width: Math.max(1, (selected ? 2.6 : 1.7) * scale),
  };

  // The outline goes on LAST, so nothing filled inside the card eats its inner
  // half — which shows up as one node in the graph having a thinner edge.
  if (component) {
    traceCardOutline(graphics, projector, position, footerDrop);
    graphics.stroke({ color: edge.colour, width: edge.width });
    // At every tier: the ring is the one mark of the status that the shape tier keeps.
    renderCrest(graphics, projector, position, component, edge, statusColour);
    return;
  }

  // A node whose component the registry does not have draws no crest, so its outline is
  // the plain rectangle it always was.
  if (traceRect(graphics, projector, card)) {
    graphics.stroke({ color: edge.colour, width: edge.width });
  }
};

/**
 * The card's outline with the top edge BROKEN where the crest crosses it.
 */
const traceCardOutline = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  footerDrop: number,
): void => {
  const card = getDrawnCardBounds(position, footerDrop);
  const half = getCrestChordHalfWidth();

  const corners = [
    { x: position.x + half, y: card.maxY },
    { x: card.maxX, y: card.maxY },
    { x: card.maxX, y: card.minY },
    { x: card.minX, y: card.minY },
    { x: card.minX, y: card.maxY },
    { x: position.x - half, y: card.maxY },
  ].map((corner) => projector.project(corner));

  const [first, ...rest] = corners;
  if (!first) return;

  graphics.moveTo(first.x, first.y);
  rest.forEach((point) => graphics.lineTo(point.x, point.y));
};

/**
 * A ring inside the crest's edge, in the status colour, on every card whose status is not
 * quiet. Widths in world units, with a floor in pixels so the ring survives the shape
 * tier, where every word is hidden.
 */
const CREST_RING = { inset: 2, width: 4, minWidthPx: 1.5 };

/**
 * The crest: a disc in the component's category hue, rising out of the title strip.
 *
 * The glyph is not here: `board-view` knocks it out of the disc from the icon pool, in
 * `canvas-field`, the same construction the badge row uses one size down.
 */
const renderCrest = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  component: ComponentDefinition,
  edge: { colour: number; width: number },
  /** The card's status colour, which rings the crest. Absent on a card with nothing wrong. */
  ringColour: number | undefined,
): void => {
  const centre = projector.project(getCrestCentre(position));
  const scale = projector.getScaleAt(position);
  const radius = CREST.radius * scale;

  graphics
    .circle(centre.x, centre.y, radius)
    .fill({ color: getThemeColour(CATEGORY_COLOUR[component.category]) });

  if (ringColour !== undefined) {
    graphics.circle(centre.x, centre.y, radius - CREST_RING.inset * scale).stroke({
      color: ringColour,
      width: Math.max(CREST_RING.minWidthPx, CREST_RING.width * scale),
    });
  }

  /*
   * Screen space, so `y` grows DOWNWARD and the crossings sit BELOW the centre.
   *
   * The card's top edge is `getCrestCentre` minus the height the disc rises above it, and
   * the arc wanted is the long way over the top — from the right-hand crossing,
   * anticlockwise, to the left-hand one.
   */
  const crossing = projector.project({ x: position.x, y: getCardBounds(position).maxY });
  const rightward = Math.atan2(
    crossing.y - centre.y,
    getCrestChordHalfWidth() * projector.getScaleAt(position),
  );

  /*
   * `moveTo` the arc's own start first, which is NOT optional.
   *
   * Pixi's `arc` draws a line from the current point to where the arc begins, and after
   * a `fill()` the current point is the origin — so without this every card on the board
   * trailed a line back to the top-left of the viewport. `pixi-notes.md` has it.
   */
  graphics
    .moveTo(centre.x + radius * Math.cos(rightward), centre.y + radius * Math.sin(rightward))
    .arc(centre.x, centre.y, radius, rightward, Math.PI - rightward, true)
    .stroke({ color: edge.colour, width: edge.width });
};

/**
 * The plates that step the replica count, in the first body row.
 *
 * The count stays put whether or not the plates are showing, so nothing moves under the
 * pointer as it arrives.
 */
const renderStepper = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
  isStepperShown: boolean,
): void => {
  const stepper = buildStepperLayout(position);

  /*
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

  if (!isStepperShown) return;

  ([stepper.minus, stepper.plus] as const).forEach((bounds, index) => {
    if (!traceRect(graphics, projector, bounds)) return;

    graphics.fill({ color: PALETTE.nodeHeader, alpha: 0.96 });

    const centre = getRectCentre(bounds);
    const arm = (bounds.maxX - bounds.minX) * GLYPH_ARM_RATIO;

    getStepperGlyph(centre, arm, index === 0 ? -1 : 1).forEach(([from, to]) => {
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
 * The icons are drawn by `board-view` from its own pool, because geometry cannot
 * rasterise an SVG; this draws the discs beneath them.
 */
const renderStatusBadges = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  scale: number,
  finding: Finding | undefined,
  opacity: number,
): void => {
  const groups = buildStatusBadgeGroups(state, finding);
  const badgeGroupCounts = toBadgeGroupCounts(groups);

  groups.forEach((group, groupIndex) => {
    const colour = getThemeColour(BADGE_LEVEL_COLOUR[group.level]);

    group.badges.forEach((_, indexInGroup) => {
      const centre = projector.project(
        getStatusBadgeCentre(position, badgeGroupCounts, groupIndex, indexInGroup),
      );

      graphics
        .circle(centre.x, centre.y, Math.max(3, STATUS_BADGE_RADIUS * scale))
        .fill({ color: colour, alpha: 0.95 * opacity })
        .stroke({
          color: PALETTE.field,
          width: Math.max(0.8, 1.4 * scale),
          alpha: 0.9 * opacity,
        });
    });
  });
};
/**
 * The utilisation gauge: a track, a fill, and a tick where the node starts
 * shedding.
 *
 * The fill is NEUTRAL now, not the status colour. Status was on three channels —
 * outline, fill and now a header icon — and the gauge was the one paying for it:
 * it meant "how full" and "how bad" at once, so a user had to decide which
 * question a colour was answering. Length says how full. The icon says how bad.
 *
 * Not drawn at all for a node with no capacity. A client cannot
 * saturate, so an empty track on one is not a meter reading zero — it is a claim
 * that the node is idle, which is false while it passes 8,000 rps. The face's
 * left slot already suppresses the `0%` for the same reason; the gauge was still
 * asserting it.
 */
const renderUtilisationBar = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  state: NodeState,
  component: ComponentDefinition | undefined,
  nominalRps: number,
  scale: number,
): void => {
  const shedAbove = component?.baseline.shedAbove;
  if (nominalRps <= 0) return;

  const track = getUtilisationBarBounds(position);

  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

  const filled = getUtilisationFillBounds(position, state.utilisation);

  // Below about a unit the quad degenerates and Pixi draws a hairline at the left
  // edge, which reads as load on a node that has none.
  if (filled.maxX - filled.minX > 1 && traceRect(graphics, projector, filled)) {
    // Dimmed, because the meter's own reading is drawn ON it — a saturated fill
    // would swallow the light text where the two overlap. At 45% that text keeps a
    // contrast of 4.8 to 1 on the fill.
    graphics.fill({ color: PALETTE.gauge, alpha: 0.45 });
  }

  /*
   * Where the component's own `shedAbove` sits, as a tick on the scale.
   *
   * The registry's number, not one derived from the current load — the whole value
   * of it is that it stays put while the fill moves past it. Without it, 85% and
   * 95% look like "quite full" and "quite full".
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

/**
 * The glyph on a stepper plate: a minus, or a plus, as line segments.
 *
 * Segments rather than a font glyph because the plate is a surface that scales
 * with the board, and a `Text` would hold a fixed pixel size over one that does
 * not. A plus is a minus with one more stroke, which is what this says.
 */
const getStepperGlyph = (centre: Point, arm: number, delta: -1 | 1): Line[] => {
  const horizontal: Line = [
    { x: centre.x - arm, y: centre.y },
    { x: centre.x + arm, y: centre.y },
  ];
  if (delta === -1) return [horizontal];

  const vertical: Line = [
    { x: centre.x, y: centre.y - arm },
    { x: centre.x, y: centre.y + arm },
  ];
  return [horizontal, vertical];
};

/** How much of the plate the glyph spans, as a fraction of its width. */
const GLYPH_ARM_RATIO = 0.28;
