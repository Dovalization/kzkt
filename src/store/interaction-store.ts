import { createStore, type StoreApi } from "zustand/vanilla";

import { type EdgeMarkKind } from "@/engine/edge-marks";
import { type ScreenRect } from "@/engine/picking";
import { type Camera, DEFAULT_CAMERA, type Point } from "@/engine/projection";

/**
 * Everything about how you are looking at the document, and nothing that is the
 * document.
 *
 * Camera and selection never go through `Command` and never reach the scene.
 * Panning is not an edit — undo has no business walking the viewport backwards
 * — and it is also what keeps the content hash meaning what it says: two people
 * looking at one design from different angles are looking at one design.
 */

/**
 * A drag in progress, as a union rather than a bag of nullable fields.
 *
 * `panStart: Point | null` alongside `marqueeFrom: Point | null` admits states
 * that cannot happen — both set at once, one set without the other — and every
 * reader then has to check for them. This shape has exactly the states a
 * pointer can be in — the `move` arm, added in step 3b, needed no changes to
 * the existing ones.
 */
export type Gesture =
  | { kind: "idle" }
  | { kind: "pan"; lastScreen: Point }
  /**
   * Dragging a node. `lastWorld` rather than `lastScreen`, because the whole
   * point is that the node follows the ground under the cursor — the same
   * reason `panCamera` is written as a world constraint.
   */
  | { kind: "move"; nodeId: string; lastWorld: Point; moved: boolean; coalesceKey: string }
  /**
   * Pulling an edge out of an output port. Held until release, which is what
   * decides whether it becomes a connection or an insertion.
   */
  | { kind: "connect"; fromNode: string; fromPort: string; toScreen: Point }
  | {
      kind: "marquee";
      fromScreen: Point;
      toScreen: Point;
      /**
       * The selection when the drag began. Held so shift-drag adds instead of
       * replacing, and so nothing is committed until the pointer comes up — a
       * marquee you drag and then abandon leaves the selection alone.
       */
      base: Selection;
    };

/**
 * What is selected, split by kind rather than a bare id set.
 *
 * The inspector renders different things for a node and an edge, and an id on
 * its own cannot say which — edges are first-class here, so "the selection" has
 * to carry that distinction rather than have every reader re-derive it.
 */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

export const EMPTY_SELECTION: Selection = { nodes: new Set(), edges: new Set() };

export const selectNodes = (ids: Iterable<string>): Selection => ({
  nodes: new Set(ids),
  edges: new Set(),
});

export const selectEdge = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set([id]),
});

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
 * stepper's addressed set and `drawNodes`, where a UUID that matches no node fails silently
 * rather than loudly.
 */
export const hoveredNodeId = (hovered: Hovered | undefined): string | undefined =>
  hovered?.kind === "node" || hovered?.kind === "badge" ? hovered.id : undefined;

export interface InteractionState {
  camera: Camera;
  selection: Selection;
  /**
   * What the pointer is over. Interaction state on the same reasoning as
   * `trafficFactor` — moving a pointer across a design does not change it.
   *
   * This is what lets a node face show state at rest and controls under the
   * pointer, which is how the replica steppers stopped costing a third of the
   * face permanently. It is also why picking has to consult it: the plates are
   * pickable only while they are drawn.
   */
  hovered: Hovered | undefined;
  /**
   * The traffic slider. Interaction state, not document state: turning the
   * traffic up asks a question about a design, it does not change one — which
   * is why `contentHash` excludes it and `solveKey` includes it.
   */
  trafficFactor: number;
  /**
   * Whether traffic is animating along the edges.
   *
   * Worth being exact about, because the button invites a wrong reading: the
   * solver is steady-state and has no clock, so this does not start or stop a
   * simulation. The numbers are the same either way — what changes is whether
   * the board draws the flow moving. Stopping is a way to read a busy graph, not
   * a way to turn the traffic off; that is what the multiplier at 0 is for.
   */
  isRunning: boolean;
  /**
   * How fast the flow animates, as a multiple. Purely a playback control — it
   * scales the render clock and nothing reaches `solve()`, which would break
   * purity for no gain.
   */
  speedFactor: number;
  gesture: Gesture;
  /**
   * Which point in the history the design is being compared against, as a
   * cursor into the log. `undefined` is "nothing pinned".
   *
   * Interaction state on the same reasoning as `trafficFactor`: comparing two
   * points asks a question about a design rather than changing one, so it must
   * not enter the history, must not move `contentHash`, and must not survive
   * into a saved document. Picking a point to compare against is not an edit,
   * and a rail that made it one would put "I looked at this" in the undo stack.
   */
  comparisonCursor: number | undefined;

  setCamera: (camera: Camera) => void;
  setTrafficFactor: (factor: number) => void;
  setRunning: (running: boolean) => void;
  setSpeedFactor: (factor: number) => void;
  setSelection: (selection: Selection) => void;
  setHovered: (hovered: Hovered | undefined) => void;
  setGesture: (gesture: Gesture) => void;
  setComparisonCursor: (cursor: number | undefined) => void;
}

export type InteractionStore = StoreApi<InteractionState>;

export function createInteractionStore(camera: Camera = DEFAULT_CAMERA): InteractionStore {
  return createStore<InteractionState>()((set) => ({
    camera,
    selection: EMPTY_SELECTION,
    hovered: undefined,
    trafficFactor: 1,
    // Starts running. A board that opens frozen looks broken rather than
    // paused, and the first thing anyone does with this tool is watch it move.
    isRunning: true,
    speedFactor: 1,
    gesture: { kind: "idle" },
    comparisonCursor: undefined,

    setCamera: (next) => set({ camera: next }),
    setTrafficFactor: (factor) => set({ trafficFactor: Math.max(0, factor) }),
    setRunning: (running) => set({ isRunning: running }),
    // Floored above zero: speed 0 is a stopped animation wearing a different
    // name, and having two controls that mean "paused" makes neither reliable.
    setSpeedFactor: (factor) => set({ speedFactor: Math.max(0.1, factor) }),
    setSelection: (selection) => set({ selection }),
    setHovered: (hovered) => set({ hovered }),
    setGesture: (next) => set({ gesture: next }),
    setComparisonCursor: (cursor) => set({ comparisonCursor: cursor }),
  }));
}

/** Shift-click semantics, kept here so the controls do not reimplement it. */
export const toggledNode = (selection: Selection, id: string): Selection => {
  const nodes = new Set(selection.nodes);
  if (!nodes.delete(id)) nodes.add(id);
  return { nodes, edges: selection.edges };
};
