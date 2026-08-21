import { createStore, type StoreApi } from "zustand/vanilla";

import { GRID_STEP, type SnapStep } from "@/board/grid";
import { type Hovered } from "@/board/hovered";
import { type Camera, DEFAULT_CAMERA, type Point } from "@/board/projection";

/**
 * Everything about how you are looking at the document, and nothing that is the
 * document.
 *
 * Camera and selection never go through `Command` and never reach the design.
 * Panning is not an edit — undo has no business walking the viewport backwards
 * — and it is also what keeps a design's canonical form meaning what it says:
 * two people looking at one design from different angles see one design.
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
   * Dragging one or more nodes. `lastWorld` rather than `lastScreen`, because
   * the whole point is that the nodes follow the ground under the cursor —
   * the same reason `panCamera` is written as a world constraint.
   *
   * `nodeIds`, not a single id: grabbing a node that is already part of a
   * multi-selection drags the whole selection, not just the one under the
   * pointer — every id moves by the same world delta each frame.
   */
  | {
      kind: "move";
      nodeIds: readonly string[];
      lastWorld: Point;
      moved: boolean;
      coalesceKey: string;
    }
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
 * The inspector renders different things for a node, an edge and a group, and
 * an id on its own cannot say which — edges are first-class here, so "the
 * selection" has to carry that distinction rather than have every reader
 * re-derive it.
 */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  groups: ReadonlySet<string>;
}

export const EMPTY_SELECTION: Selection = { nodes: new Set(), edges: new Set(), groups: new Set() };

export const selectNodes = (ids: Iterable<string>): Selection => ({
  nodes: new Set(ids),
  edges: new Set(),
  groups: new Set(),
});

export const selectEdge = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set([id]),
  groups: new Set(),
});

export const selectGroup = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set(),
  groups: new Set([id]),
});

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
   * is why `canonicalDesignForm` excludes it and `solveKey` includes it.
   */
  trafficFactor: number;
  /**
   * Usd per cost unit-month, the one assumption `costMonthly` grading needs.
   * `undefined` until set — an SLO reads that as `not-modelled`, the same
   * honest default every other unreachable metric gets, rather than a
   * currency the tool invented on a team's behalf.
   *
   * Interaction state on the same reasoning as `trafficFactor`: two people
   * costing one design at different blended rates are looking at one design,
   * so this must not enter `canonicalDesignForm` and must not survive into a
   * saved document. `solveKey` has no reason to include it either — it prices
   * a solve's output, and never reaches `solve()` itself.
   */
  costRate: number | undefined;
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
  gesture: Gesture;
  /**
   * Which point in the history the design is being compared against, as a log
   * position — `0` is the design as opened. `undefined` is "nothing pinned".
   *
   * Interaction state on the same reasoning as `trafficFactor`: comparing two
   * points asks a question about a design rather than changing one, so it must
   * not enter the history and must not survive into a saved document. Picking a
   * point to compare against is not an edit, and a rail that made it one would
   * put "I looked at this" in the undo stack.
   */
  comparisonPosition: number | undefined;
  /**
   * How far a dragged node moves at a time.
   *
   * UI state rather than Design data — it decides how the board behaves, not
   * what a design IS, which is the same carve-out `CLAUDE.md` makes for which
   * panel is open and which theme is on. Two people editing one design may
   * choose differently and never fight, because `SNAP_STEPS` is a ladder where
   * each step divides the next.
   */
  snapStep: SnapStep;
  setCamera: (camera: Camera) => void;
  setTrafficFactor: (factor: number) => void;
  setCostRate: (rate: number | undefined) => void;
  setRunning: (running: boolean) => void;
  setSelection: (selection: Selection) => void;
  setHovered: (hovered: Hovered | undefined) => void;
  setGesture: (gesture: Gesture) => void;
  setComparisonPosition: (logPosition: number | undefined) => void;
  setSnapStep: (step: SnapStep) => void;
}

export type InteractionStore = StoreApi<InteractionState>;

export function createInteractionStore(camera: Camera = DEFAULT_CAMERA): InteractionStore {
  return createStore<InteractionState>()((set) => ({
    camera,
    selection: EMPTY_SELECTION,
    hovered: undefined,
    trafficFactor: 1,
    costRate: undefined,
    // Starts running. A board that opens frozen looks broken rather than
    // paused, and the first thing anyone does with this tool is watch it move.
    isRunning: true,
    gesture: { kind: "idle" },
    comparisonPosition: undefined,
    snapStep: GRID_STEP,

    setCamera: (next) => set({ camera: next }),
    setTrafficFactor: (factor) => set({ trafficFactor: Math.max(0, factor) }),
    setCostRate: (rate) => set({ costRate: rate !== undefined && rate < 0 ? 0 : rate }),
    setRunning: (running) => set({ isRunning: running }),
    setSelection: (selection) => set({ selection }),
    setHovered: (hovered) => set({ hovered }),
    setGesture: (next) => set({ gesture: next }),
    setComparisonPosition: (logPosition) => set({ comparisonPosition: logPosition }),
    setSnapStep: (step) => set({ snapStep: step }),
  }));
}

/** Shift-click semantics, kept here so the controls do not reimplement it. */
export const toggledNode = (selection: Selection, id: string): Selection => {
  const nodes = new Set(selection.nodes);
  if (!nodes.delete(id)) nodes.add(id);
  return { nodes, edges: selection.edges, groups: selection.groups };
};
