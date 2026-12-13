import { getEdge } from "kzkt/design/lookup";

import { buildReplicaCounts, buildStackUnits, toDrawnAttachment } from "@/board/drawn-attachment";
import { buildEdgeAttachments, type EdgeAttachment } from "@/board/edge-attachments";
import { getEdgeApexPoint, getEdgeBadgeBounds, getEdgePanelSide } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { getOpenFooterDrop, getStatusBadgeGroupBounds } from "@/board/node-frame";
import { containsPoint, getBodyRowBounds } from "@/board/node-geometry";
import { type BoardShowing, type Hit, toScreenRect } from "@/board/picking";
import { type Point, type Projector, type WorldRect } from "@/board/projection";

import type { Hovered } from "@/board/hovered";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * A hit, turned into hover state — which means resolving where the thing IS.
 *
 * Separate from `viewport-controls`, which turns pointer events into gestures,
 * selection and commands. This answers one question with no side effects at
 * all, and the marks that need a rectangle are the only reason it needs a
 * projector.
 *
 * ── Why the rectangle is computed HERE ───────────────────────
 *
 * Two marks raise a tooltip — a node's status badge and an edge's finding disc
 * — and both are drawn in Pixi, so neither has a DOM element to anchor to. The
 * answer is a virtual anchor over the mark's own screen box, and the box has to
 * be measured somewhere that holds the camera and the hit at the same moment.
 * That is here. Doing it in React instead would put a projector in a component,
 * and a component that holds a projector re-renders on every pan — the exact
 * cost that got the per-node HTML overlay deleted. `CLAUDE.md` records the test
 * an HTML overlay has to pass; a snapshotted screen rect is what passes it.
 *
 * The MARK's box rather than the pointer's position, in both cases. Anchoring
 * to the pointer was tried and is wrong: entering a disc from the left and from
 * the right put the same tooltip in two different places, which reads as jitter
 * rather than as pointing at anything.
 */

/**
 * The endpoints an edge is drawn between, or nothing if either end is missing.
 *
 * Given the open footers and the solved fleets, a bottom end meets its card where the line is
 * stroked, which is also the line the edge badges are laid out on.
 */
const getEdgeAttachment = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  edgeId: string,
  showing: Pick<BoardShowing, "openFooterNodeIds" | "solvedReplicaCounts">,
): EdgeAttachment | undefined => {
  const edge = getEdge(design, edgeId);
  if (!edge) return undefined;

  const placed = buildEdgeAttachments(design, components).get(edgeId);
  const attachment =
    placed &&
    toDrawnAttachment(
      placed,
      getOpenFooterDrop(showing.openFooterNodeIds, edge.from.nodeId),
      getOpenFooterDrop(showing.openFooterNodeIds, edge.to.nodeId),
      buildStackUnits(buildReplicaCounts(design, showing.solvedReplicaCounts ?? new Map()), edge),
    );

  /*
   * The whole attachment, not the two points off it. Every reader here has to
   * walk the SAME path the renderer strokes, and the sides and the router's
   * turns are half of what decides that shape — an apex taken without them
   * lands 143 world units off the line on `checkout.fan-out`'s `orders-ledger`,
   * which is further than a card is tall.
   */
  return attachment;
};

/**
 * A world box as a screen rect, falling back to a zero-size rect at the pointer.
 *
 * The fallback is for a mark whose subject vanished between the pick and this
 * line — a node deleted under the pointer. A tooltip at the pointer is a worse
 * anchor than one on the mark and a better outcome than none.
 */
const buildProjectedRect = (projector: Projector, world: WorldRect | undefined, point: Point) =>
  world
    ? toScreenRect(
        projector.project({ x: world.minX, y: world.maxY }),
        projector.project({ x: world.maxX, y: world.minY }),
      )
    : toScreenRect(point, point);

/**
 * What the pointer is over, or nothing.
 *
 * A port or a stepper resolves to its node: hovering is about which THING you
 * are addressing, and the parts of a face are not separately hoverable — they
 * are what the node reveals once you are on it. A MARK does not resolve to its
 * subject, because a mark is the thing you are pointing at and it has something
 * of its own to say.
 */
export const buildHoverTarget = (
  hit: Hit | undefined,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  point: Point,
  showing: BoardShowing,
): Hovered | undefined => {
  /*
   * Neither a group nor a handle. A group's bare region has nothing of its own
   * to show, the same reading an empty patch of board gets; a handle is a thing
   * you GRAB, and a panel about it would sit under the pointer that is about to
   * drag it.
   */
  if (!hit || hit.kind === "group" || hit.kind === "edgeEnd" || hit.kind === "edgeSegment")
    return undefined;

  return resolve(hit, design, components, projector, point, showing);
};

/**
 * The cursor a hit asks the board to wear.
 *
 * **A segment bar states its axis by lying across the segment, and the cursor is the
 * other half of that.** The bar says which way the segment goes; `col-resize` and
 * `row-resize` say which way it moves, which is the answer somebody actually
 * wants before they press. draw.io sets exactly these two on the same control.
 *
 * Only the handles have anything to say, so everything else is `default`. A
 * board that changed cursor over every card would be saying something about all
 * of them, and the thing worth pointing out is the mark that is not obviously a
 * control.
 */
export const getBoardCursorName = (hit: Hit | undefined): string => {
  if (hit?.kind === "edgeSegment") return hit.isHorizontal ? "row-resize" : "col-resize";
  // An end is picked UP and put somewhere, which is a grab rather than a slide.
  if (hit?.kind === "edgeEnd") return "grab";
  if (hit?.kind === "port") return "crosshair";

  return "default";
};

const resolve = (
  // Never a group or a handle — `buildHoverTarget` filters all three out first.
  hit: Exclude<Hit, { kind: "group" } | { kind: "edgeEnd" } | { kind: "edgeSegment" }>,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  point: Point,
  showing: BoardShowing,
): Hovered => {
  /*
   * The apex, projected — a POINT rather than a box, matching the fallback
   * `buildProjectedRect` takes for a vanished subject. There is no drawn box to
   * measure here the way a badge has one; the apex is what every edge already
   * names (`getEdgeBadgeCentre` starts its row there too), and it keeps the panel
   * still while the pointer runs along the curve.
   */
  if (hit.kind === "edge") {
    const attachment = getEdgeAttachment(design, components, hit.edgeId, showing);
    const anchor = attachment
      ? projector.project(getEdgeApexPoint(attachment.from, attachment.to, attachment))
      : point;

    return {
      kind: "edge",
      edgeId: hit.edgeId,
      screen: toScreenRect(anchor, anchor),
      // Across the chord, away from the bow: the cards sit at the edge's ENDS,
      // so the along-chord axis is exactly where they are.
      panelSide: attachment ? getEdgePanelSide(attachment.from, attachment.to, attachment) : "top",
    };
  }

  if (hit.kind === "edgeBadge") {
    const attachment = getEdgeAttachment(design, components, hit.edgeId, showing);
    // The slot, from the same list the hit test indexed. Re-deriving the order
    // here would be the second assembly of a packed row that has to match.
    const slot =
      hit.badge === "label" ? -1 : (showing.edgeBadges?.get(hit.edgeId) ?? []).indexOf(hit.badge);
    // A label's icon is not in that row: the renderer put it where its words did not fit.
    const labelIcon =
      hit.badge === "label" ? showing.edgeAnnotationIcons?.get(hit.edgeId) : undefined;
    const world = labelIcon
      ? {
          minX: labelIcon.centre.x - labelIcon.radius,
          maxX: labelIcon.centre.x + labelIcon.radius,
          minY: labelIcon.centre.y - labelIcon.radius,
          maxY: labelIcon.centre.y + labelIcon.radius,
        }
      : attachment &&
        getEdgeBadgeBounds(attachment.from, attachment.to, Math.max(0, slot), attachment);

    return {
      kind: "edgeBadge",
      edgeId: hit.edgeId,
      badge: hit.badge,
      screen: buildProjectedRect(projector, world, point),
      // The same side the line's own panel opens on, because they are one panel
      // now — pointing at a disc and pointing at its edge must not put the
      // answer in two different places.
      panelSide: attachment ? getEdgePanelSide(attachment.from, attachment.to, attachment) : "top",
    };
  }

  if (hit.kind === "badgeGroup") {
    const at = resolvePositions(design).get(hit.nodeId);
    // The whole run's box, so the tooltip sits under the group it names rather
    // than under whichever disc the pointer happened to enter.
    const badgeGroupCounts = showing.badgeGroupCounts?.get(hit.nodeId);

    return {
      kind: "badgeGroup",
      nodeId: hit.nodeId,
      index: hit.index,
      screen: buildProjectedRect(
        projector,
        at && badgeGroupCounts && getStatusBadgeGroupBounds(at, badgeGroupCounts, hit.index),
        point,
      ),
    };
  }

  /*
   * An OUT port dot names itself; everything else on a card resolves to the card.
   *
   * Only `out`, because only an out port has anything a hover would announce —
   * an in port falls through to the node, which is the same reading the click
   * handler gives it. `grow-node.ts` has why a dot needs announcing at all.
   */
  if (hit.kind === "port") return { kind: "port", nodeId: hit.nodeId, side: hit.side };

  const waitsOnRowIndex = showing.waitsOnRows?.get(hit.nodeId);
  const at = resolvePositions(design).get(hit.nodeId);
  const waitsOnRow =
    waitsOnRowIndex === undefined || !at ? undefined : getBodyRowBounds(at, waitsOnRowIndex);
  const world = projector.unproject(point);
  const isOverWaitsOnRow =
    hit.kind === "node" &&
    waitsOnRow !== undefined &&
    world !== null &&
    containsPoint(waitsOnRow, world);
  if (isOverWaitsOnRow)
    return {
      kind: "waitsOn",
      nodeId: hit.nodeId,
      screen: buildProjectedRect(projector, waitsOnRow, point),
    };

  return { kind: "node", nodeId: hit.nodeId };
};
