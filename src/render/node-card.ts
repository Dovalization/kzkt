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
 *
 * Split out of `graph-layer.ts` at Phase 50, on that file's line budget and on a seam
 * the phase itself drew. What is left over there is the node LAYER — which cards exist,
 * where they stack, their ports, the selection bracket, the replica ghosts — and this is
 * what one card says. The two meet at `renderCard`, which `renderNodes` calls once per
 * node per frame.
 *
 * Reading order, top to bottom, which the geometry mirrors: the crest says what kind of
 * thing this is, the name says which one, the rows say what it is doing, and the meter
 * says how close to its limit that is. `node-geometry.ts` owns every coordinate here.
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
   *
   * The card, its outline colour, its meter and its type icon are drawn at every
   * tier, because none of them is READ — they are a shape, a hue, a bar and a
   * silhouette, and all four survive being forty pixels wide. Everything gated on
   * this is something the eye has to resolve as a symbol or a word.
   */
  tier: DetailTier;
  /** How far the card's bottom has grown over its footer, in world units. */
  footerDrop: number;
  /** How far the footer is open, 0 to 1. The badges fade in and out on it. */
  footerOpening: number;
}

/**
 * A stage per node, pooled by id and ordered back to front.
 *
 * The order is `renderables`' own, which `buildPlacedNodes` fixed and `pickAt`
 * resolves overlaps in — painting and picking read the same list, so they cannot
 * disagree about which of two stacked nodes is in front.
 */
export const renderCard = (
  graphics: Graphics,
  projector: Projector,
  { position, component, state, nominalRps }: RenderableNode,
  { selected, isStepperShown, finding, tier, footerDrop, footerOpening }: CardContext,
): void => {
  graphics.clear();

  const scale = projector.getScaleAt(position);

  const card = getDrawnCardBounds(position, footerDrop);

  // The replica stack is NOT drawn here. It belongs behind the edges — see
  // `renderReplicaStacks` — so a line entering a busy node passes over the
  // ghosts and under the card that is actually the node.

  if (traceRect(graphics, projector, card)) {
    // Opaque. It sat at 0.94 with no reason recorded, and what that bought was
    // the grid showing faintly through every card on the board — which reads as
    // a card that has not finished loading rather than as depth. The replica
    // stack behind it keeps its own translucency, where being seen through IS
    // the cue that those are ghosts.
    graphics.fill({ color: PALETTE.nodeFill, alpha: 1 });
  }

  /*
   * The title strip, under the crest and behind the name.
   *
   * Flush to the top edge and full width, so the crest rises OUT of a band rather than
   * sitting on a flat face — which is the difference between one shape leaving another
   * and two shapes that happen to touch. It also replaces the translucent plate the name
   * used to carry when it was drawn on bare board above the card: a plate fitted to the
   * text read as a bar behind a word, where a band that reaches both edges reads as part
   * of the card.
   *
   * Not gated on the tier. A card at `shape` draws no figures and still has an identity,
   * and the strip plus the crest is exactly what that identity is.
   */
  if (traceRect(graphics, projector, getCardHeaderBounds(position))) {
    graphics.fill({ color: PALETTE.nodeHeader, alpha: 1 });
  }

  /*
   * The rule under the count, separating the one editable value from the
   * readings — and the stepper pill that holds the count itself.
   *
   * Both are gated on the same tier because both are chrome for text. A rule
   * divides two things; with the count above it hidden and the rows below it
   * hidden, it divides nothing and the card reads as a panel that failed to
   * load rather than as a component. The pill is the same argument: it is a
   * container for a figure that is not being drawn.
   *
   * Selection counts alongside hover because a touch pointer has no hover at all.
   */
  if (showsFigures(tier)) {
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
   *
   * Lifted out of the block below when the crest arrived: the crest carries the SAME
   * stroke, which is what makes the two read as one outline detouring around it rather
   * than as a disc stuck on a card.
   */
  const bodyRows = state
    ? buildBodyRows(state, component?.archetype, component?.baseline.shedAbove)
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
 *
 * One open path rather than a closed rect, starting at the right-hand crossing and
 * running the long way round to the left-hand one. `renderCrest` then strokes the arc
 * between those two points, so the two together are a single continuous outline that
 * detours over the crest — which is what "cresting" means and what the first pass did
 * not do: a full circle stroked on top of an unbroken rectangle draws its lower arc
 * across the card's own interior, and the disc reads as laid on rather than rising out.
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
 * **Filled whole and stroked only ABOVE the card's top edge**, which is the whole of the
 * knockout. `traceCardOutline` stops the outline at the two points the disc crosses that
 * edge and this arc carries it over the top, so the card and the crest share one
 * continuous line. The first pass stroked the full circle over an unbroken rectangle,
 * and its lower arc cut across the card's interior — which is what made the disc read as
 * a badge laid on the card rather than as part of it.
 *
 * At EVERY tier, `shape` included. Everything else on the card is gated on
 * `showsFigures` because it has to be read; a crest is a shape and a hue, and both
 * survive being small — which makes it the one thing a zoomed-out board still says
 * about what its nodes are.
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
 * Back in the canvas after a detour through HTML, and back INSIDE the card after a detour
 * through the left margin — `buildStepperLayout` lists all six placements and why each failed.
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
const renderStepper = (
  graphics: Graphics,
  projector: Projector,
  position: Point,
  scale: number,
  isStepperShown: boolean,
): void => {
  const stepper = buildStepperLayout(position);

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

  if (!isStepperShown) return;

  ([stepper.minus, stepper.plus] as const).forEach((bounds, index) => {
    if (!traceRect(graphics, projector, bounds)) return;

    // A step lighter than the pill, so the two plates read as controls ON the row rather
    // than as two more pills that happen to be square.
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
 * A disc with its icon knocked out, the treatment the single status badge already had —
 * which is what makes a badge read as a chip rather than as an icon floating on the board.
 * The icons are drawn by `board-view` from its own pool, because geometry cannot
 * rasterise an SVG; this draws the discs beneath them.
 *
 * Nothing at all when nothing is wrong, which is the point: a badge on every node in a
 * working design flags none of them.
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
    // ONE colour for the run, from the level rather than from each badge — that is
    // what makes three reds read as one claim about the node instead of three
    // badges that happen to match.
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
 * The tick is what makes it readable as more than a progress indicator. Without
 * it, 85% and 95% look like "quite full" and "quite full"; with the component's
 * own `shedAbove` marked on the track, one of them is visibly past the line the
 * registry drew and the other is not.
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

  // One track, no frame and no cells. The battery layout is recorded in
  // `node-geometry` along with why it came out: a chunky bar already carrying its
  // own reading and a `shedAbove` tick had no room left for dividers as well.
  if (!traceRect(graphics, projector, track)) return;
  graphics.fill({ color: PALETTE.meterTrack, alpha: 1 });

  const filled = getUtilisationFillBounds(position, state.utilisation);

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
