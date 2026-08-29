import { type EdgeMarkKind } from "@/board/edge-marks";
import { type EdgeSide, type ScreenRect } from "@/board/picking";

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
 * Ports and steppers resolve to their node: a hover is about which THING you
 * are addressing, and the parts of a node face are not separately hoverable —
 * they are what the node reveals once you are on it.
 *
 * **Every `screen` below is the MARK's own box, snapshotted at hover-enter.**
 * Never the pointer, which was tried and jitters — entering one disc from the
 * left and from the right put the same tooltip in two places. Never a live
 * projection either: projecting inside React re-renders on every pan, the exact
 * cost that got the per-node HTML overlay deleted. `viewport-controls` clears
 * hover the moment a gesture starts, so a stale rect is never a visible one.
 */
export type Hovered =
  | { kind: "node"; id: string }
  /**
   * A hover on the edge's own line, not a disc on it.
   *
   * A curve has no box, so `screen` is the projected APEX (`edgeApexPoint`) —
   * the pointer can enter this edge's generous tolerance from either side and
   * both have to land the tooltip in one place.
   */
  | {
      kind: "edge";
      id: string;
      screen: ScreenRect;
      /**
       * Which way the panel should open, from the edge's own geometry.
       *
       * Carried rather than chosen by the component, because the component has
       * no projector and must never hold one — the cost that killed the HTML
       * overlay. `edgePanelSide` decides it where the geometry already lives.
       */
      side: EdgeSide;
    }
  /** A badge in a node's status badge row, and the box it occupies. */
  | { kind: "badge"; id: string; index: number; screen: ScreenRect }
  /**
   * A disc on an edge — its worst finding, or its mode.
   *
   * `id` is the EDGE's. `mark` names WHICH disc rather than indexing a row: the
   * two sit at fixed points on the curve and each means one thing, where a
   * node's badge row is packed and only an index can say which fault the third
   * disc is.
   */
  | { kind: "edgeBadge"; id: string; mark: EdgeMarkKind; screen: ScreenRect; side: EdgeSide };

/**
 * Whether two hovers are the same THING, ignoring the geometry that came with it.
 *
 * `screen` is excluded, which matters less now that it is the mark's own rect rather than
 * the pointer's position — the rect is stable while the pointer is inside one disc, so
 * comparing it would rarely fire. Excluded anyway, because it would fire on a camera move,
 * and this predicate is the only thing standing between `setHovered` and pointer rate.
 */
export const sameHovered = (left: Hovered | undefined, right: Hovered | undefined): boolean =>
  left?.kind === right?.kind &&
  left?.id === right?.id &&
  (left?.kind === "badge" ? left.index : undefined) ===
    (right?.kind === "badge" ? right.index : undefined) &&
  // Two discs on ONE edge, so the id alone cannot tell them apart. Without this,
  // crossing from an edge's mode disc to its finding disc left the first
  // tooltip up, naming the mark the pointer had already left.
  (left?.kind === "edgeBadge" ? left.mark : undefined) ===
    (right?.kind === "edgeBadge" ? right.mark : undefined);

/**
 * Which node a hover is ON, whether the pointer is over the card or one of its badges.
 *
 * Both count as the node: hovering a warning should still brighten that node's ports and
 * reveal its stepper, because the mark belongs to it. Without this, a pointer crossing the
 * status badge row would make the node's own controls disappear.
 *
 * Answered kind by kind rather than as "anything that is not an edge". The negative
 * form was right with three kinds and became a bug with four: `edgeBadge.id` is an
 * EDGE's, and `!== "edge"` handed it back as a node's — reaching the stepper's
 * addressed set and `renderNodes`, where a UUID matching no node fails silently.
 *
 * The `never` is what stops that happening a second time, and is the same guard
 * `hitNodeId` uses for the same question about a `Hit`: a fifth kind does not
 * compile until somebody says which side it falls on.
 */
export const hoveredNodeId = (hovered: Hovered | undefined): string | undefined => {
  if (!hovered) return undefined;

  switch (hovered.kind) {
    case "node":
    case "badge":
      return hovered.id;
    case "edge":
    case "edgeBadge":
      return undefined;
    default: {
      const exhaustive: never = hovered;
      return exhaustive;
    }
  }
};
