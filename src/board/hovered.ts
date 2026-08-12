import { type EdgeMarkKind } from "@/board/edge-marks";
import { type ScreenRect } from "@/board/picking";

/**
 * What the pointer is over, and the two questions everything asks about it.
 *
 * Extracted from `interaction-store.ts`, where it was written and where it did
 * not belong. None of this is store state: `Hovered` is the vocabulary three
 * layers share — the renderer draws by it, hit-testing produces it, the store
 * merely holds one — and both functions are pure predicates over a value.
 *
 * The tell was `render/board-view.ts` importing `@/store/interaction-store`,
 * which reads as the renderer reaching into a store and is the one thing it is
 * not allowed to do. It never was: it wanted a type and a helper. Moving them
 * makes "the renderer never reads a store" true by construction rather than
 * true on inspection, which is what lets a lint rule say it.
 */

/**
 * What the pointer is over, at rest.
 *
 * Ports and steppers resolve to their node: a hover is about which THING you
 * are addressing, and the parts of a node face are not separately hoverable —
 * they are what the node reveals once you are on it.
 */
export type Hovered =
  | { kind: "node"; id: string }
  /**
   * A hover on the edge's own line — not a disc on it — and where a tooltip
   * naming its tracks anchors.
   *
   * `screen` is the projected APEX (`edgeApexPoint`), not the pointer's
   * position, for the same reason a badge's rect is the mark's own box: the
   * pointer can enter this edge's generous hit tolerance from either side of
   * the curve, and both have to land the tooltip in the same place or it reads
   * as jitter rather than as pointing at anything. Snapshotted once at
   * hover-enter, since `sameHovered` does not compare it and moving along the
   * same edge never re-fires `setHovered`.
   */
  | { kind: "edge"; id: string; screen: ScreenRect }
  /**
   * A badge in a node's status badge row, and the rectangle it occupies on screen.
   *
   * The MARK's rect, not the pointer's position. Anchoring to the pointer was tried and is
   * wrong: entering a disc from the left and from the right gave the same badge a tooltip in
   * two different places, which reads as jitter rather than as pointing at anything.
   *
   * A snapshot rather than a live projection, which is what keeps a tooltip from tracking
   * the camera — projecting inside React would re-render it on every pan, the exact cost
   * that got the per-node HTML overlay deleted. `viewport-controls` clears hover the moment
   * a gesture starts, so a stale rect is never a visible one.
   */
  | { kind: "badge"; id: string; index: number; screen: ScreenRect }
  /**
   * A disc on an edge — its worst finding, or its mode — and the rectangle it
   * occupies on screen.
   *
   * `id` is the EDGE's. `mark` names WHICH disc rather than indexing a row: the
   * two sit at fixed points on the curve and each means one thing, where a node's
   * badge row is packed and only an index can say which fault the third disc is.
   *
   * Everything said above about the rect applies unchanged — it is the disc's own
   * box, snapshotted, because anchoring to the pointer jitters and projecting in
   * React re-renders on every pan.
   */
  | { kind: "edgeBadge"; id: string; mark: EdgeMarkKind; screen: ScreenRect };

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
 * Written as "these two kinds carry a node id" rather than "anything that is not an edge".
 * The negative form was correct with three kinds and became a bug with four: `edgeBadge.id`
 * is an EDGE's, and `!== "edge"` would have handed it back as a node's — reaching the
 * stepper's addressed set and `renderNodes`, where a UUID that matches no node fails silently
 * rather than loudly.
 */
export const hoveredNodeId = (hovered: Hovered | undefined): string | undefined =>
  hovered?.kind === "node" || hovered?.kind === "badge" ? hovered.id : undefined;
