import { type EdgeBadgeKind } from "@/board/edge-badges";
import { type PanelSide, type ScreenRect } from "@/board/picking";

import type { EdgeSide } from "kzkt/design/design";

/**
 * What the pointer is over, and the two questions everything asks about it.
 *
 * Extracted from `board/store.ts`, where it was written and where it did
 * not belong. None of this is store state: `Hovered` is the vocabulary three
 * layers share — the renderer draws by it, hit-testing produces it, the store
 * merely holds one — and both functions are pure predicates over a value.
 *
 * The tell was `render/board-view.ts` importing the interaction store, which
 * reads as the renderer reaching into one and is the one thing it may not do.
 * It never was: it wanted a type and a helper. Moving them makes "the renderer
 * never reads a store" true by construction rather than on inspection, which is
 * what lets a lint rule say it.
 */

/**
 * What the pointer is over, at rest.
 *
 * Steppers resolve to their node: a hover is about which THING you are
 * addressing, and most of a node face is not separately hoverable — it is what
 * the node reveals once you are on it.
 *
 * **An OUT port is the exception, and it earned it by growing a second
 * gesture.** It used to resolve to its node like the rest, which was right while
 * a dot did one thing: you dragged from it, and a drag says which dot it started
 * on by starting there. A click does not — it has to be told, before it happens,
 * that this dot will do something — so the dot has to be able to say it is the
 * one under the pointer. `grow-node.ts` has what the click does.
 *
 * **Every `screen` below is the MARK's own box, snapshotted at hover-enter.**
 * Never the pointer, which was tried and jitters — entering one disc from the
 * left and from the right put the same tooltip in two places. Never a live
 * projection either: projecting inside React re-renders on every pan, the exact
 * cost that got the per-node HTML overlay deleted. `viewport-controls` clears
 * hover the moment a gesture starts, so a stale rect is never a visible one.
 */
export type Hovered =
  | { kind: "node"; nodeId: string }
  /**
   * A hover on the edge's own line, not a disc on it.
   *
   * A curve has no box, so `screen` is the projected APEX (`getEdgeApexPoint`) —
   * the pointer can enter this edge's generous tolerance from either side and
   * both have to land the tooltip in one place.
   */
  | {
      kind: "edge";
      edgeId: string;
      screen: ScreenRect;
      /**
       * Which way the panel should open, from the edge's own geometry.
       *
       * Carried rather than chosen by the component, because the component has
       * no projector and must never hold one — the cost that killed the HTML
       * overlay. `getEdgePanelSide` decides it where the geometry already lives.
       */
      panelSide: PanelSide;
    }
  /** A badge in a node's status badge row, and the box it occupies. */
  | { kind: "badgeGroup"; nodeId: string; index: number; screen: ScreenRect }
  | { kind: "waitsOn"; nodeId: string; screen: ScreenRect }
  /**
   * One OUT port dot on a card. `nodeId` is the NODE's.
   *
   * No `screen`, because it raises no tooltip — what it changes is how the dot
   * itself is drawn, which happens in world space with everything else.
   */
  | { kind: "port"; nodeId: string; side: EdgeSide }
  /**
   * A disc on an edge — its worst finding, or its mode.
   *
   * `edgeId` is the EDGE's. `badge` names WHICH disc rather than indexing a row: the
   * two sit at fixed points on the curve and each means one thing, where a
   * node's badge row is packed and only an index can say which fault the third
   * disc is.
   */
  | {
      kind: "edgeBadge";
      edgeId: string;
      /** `label` is the icon of a label that did not fit beside its edge. */
      badge: EdgeBadgeKind | "label";
      screen: ScreenRect;
      panelSide: PanelSide;
    };

/**
 * Whether two hovers are the same THING, ignoring the geometry that came with it.
 *
 * `screen` is excluded, which matters less now that it is the mark's own rect rather than
 * the pointer's position — the rect is stable while the pointer is inside one disc, so
 * comparing it would rarely fire. Excluded anyway, because it would fire on a camera move,
 * and this predicate is the only thing standing between `setHovered` and pointer rate.
 */
const getHoveredSubjectId = (hovered: Hovered | undefined): string | undefined =>
  hovered?.kind === "edge" || hovered?.kind === "edgeBadge" ? hovered.edgeId : hovered?.nodeId;

export const isSameHovered = (left: Hovered | undefined, right: Hovered | undefined): boolean =>
  left?.kind === right?.kind &&
  getHoveredSubjectId(left) === getHoveredSubjectId(right) &&
  (left?.kind === "badgeGroup" ? left.index : undefined) ===
    (right?.kind === "badgeGroup" ? right.index : undefined) &&
  // Two discs on ONE edge, so the id alone cannot tell them apart. Without this,
  // crossing from an edge's mode disc to its finding disc left the first
  // tooltip up, naming the mark the pointer had already left.
  (left?.kind === "edgeBadge" ? left.badge : undefined) ===
    (right?.kind === "edgeBadge" ? right.badge : undefined) &&
  // Four dots on ONE card, so the node id alone cannot tell them apart. Without
  // this, crossing from a card's right dot to its top one would leave the plus
  // in the dot the pointer had already left.
  (left?.kind === "port" ? left.side : undefined) ===
    (right?.kind === "port" ? right.side : undefined);

/**
 * Which node a hover is ON, whether the pointer is over the card or one of its badges.
 *
 * Both count as the node: hovering a warning should still brighten that node's ports and
 * reveal its stepper, because the mark belongs to it. Without this, a pointer crossing the
 * status badge row would make the node's own controls disappear.
 *
 * Answered kind by kind rather than as "anything that is not an edge". The negative
 * form was right with three kinds and became a bug with four: an `edgeBadge` holds an
 * EDGE's id, and `!== "edge"` handed it back as a node's — reaching the stepper's
 * addressed set and `renderNodes`, where a UUID matching no node fails silently.
 *
 * The `never` is what stops that happening a second time, and is the same guard
 * `getHitNodeId` uses for the same question about a `Hit`: a fifth kind does not
 * compile until somebody says which side it falls on.
 */
export const getHoveredNodeId = (hovered: Hovered | undefined): string | undefined => {
  if (!hovered) return undefined;

  switch (hovered.kind) {
    // A dot belongs to its card, so pointing at one keeps the card addressed —
    // which is what goes on drawing the other three dots to point at next.
    case "node":
    case "badgeGroup":
    case "waitsOn":
    case "port":
      return hovered.nodeId;
    case "edge":
    case "edgeBadge":
      return undefined;
    default: {
      const exhaustive: never = hovered;
      return exhaustive;
    }
  }
};
