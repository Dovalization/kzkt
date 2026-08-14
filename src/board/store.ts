import { createStore, type StoreApi } from "zustand/vanilla";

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

/**
 * Whether somebody else's connection holds this entity. Your own hold is not a
 * refusal, and with no room nobody holds anything.
 */
export const isHeldByAnother = (
  locks: ReadonlyMap<string, string>,
  entityId: string,
  selfConnectionId: string | null,
): boolean => {
  const holder = locks.get(entityId);
  return holder !== undefined && holder !== selfConnectionId;
};

/**
 * Every entity somebody else has, as a set — for the callers that ask about
 * several at once and would otherwise re-derive the test per id.
 */
export const heldByOthersIn = (
  locks: ReadonlyMap<string, string>,
  selfConnectionId: string | null,
): ReadonlySet<string> =>
  new Set(
    [...locks]
      .filter(([, connectionId]) => connectionId !== selfConnectionId)
      .map(([entityId]) => entityId),
  );

/**
 * A selection with the nodes somebody else is holding taken out, and the first
 * holder found — for whoever has to say why.
 *
 * The gate for the whole phase, in one place. **Selecting a node is how you
 * claim it** (`docs/MILESTONE-17.md`, step 5), so two people cannot hold one
 * node precisely because two people cannot select it, and every path that sets
 * a selection — a click, a marquee, a finding, an inspector link — is covered
 * by the one function rather than by four remembering to check.
 */
export const withoutHeldNodes = (
  selection: Selection,
  locks: ReadonlyMap<string, string>,
  selfConnectionId: string | null,
): { selection: Selection; refusedBy: string | null } => {
  const held = [...selection.nodes].filter((nodeId) =>
    isHeldByAnother(locks, nodeId, selfConnectionId),
  );
  const refusedBy = held.at(0);
  if (refusedBy === undefined) return { selection, refusedBy: null };

  const taken = new Set(held);
  return {
    selection: {
      nodes: new Set([...selection.nodes].filter((nodeId) => !taken.has(nodeId))),
      edges: selection.edges,
      groups: selection.groups,
    },
    refusedBy: locks.get(refusedBy) ?? null,
  };
};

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
   * entityId → the connection holding it, as the room last said. Empty
   * whenever there is no room, which is what keeps single-player ungated.
   *
   * Room state rather than viewport state, and here anyway: a lock decides what
   * you are allowed to SELECT, and selection is this store's. Mirrored into the
   * design store too, where it decides what may be dispatched — two readers of
   * one fact, pushed by `RealtimeProvider`, rather than either store reaching
   * for the other.
   */
  locks: ReadonlyMap<string, string>;
  /** This client's own connection, so its own holds read as available. */
  selfConnectionId: string | null;
  /**
   * The last selection refused because somebody else was holding what it named,
   * carrying that holder's connection — not their name, which this store has no
   * business knowing. The frame resolves one to the other.
   *
   * `occurrence` counts refusals rather than flagging one, on the same
   * reasoning as the design store's `rejection`: clicking a held node twice is
   * two events, and a listener keyed on the count fires for both.
   */
  selectionRefusal: { holderConnectionId: string | null; occurrence: number } | null;

  setCamera: (camera: Camera) => void;
  setTrafficFactor: (factor: number) => void;
  setCostRate: (rate: number | undefined) => void;
  setRunning: (running: boolean) => void;
  /**
   * Gated: a node somebody else is holding never enters the selection, and
   * being turned away is announced. A bulk gesture that should skip quietly
   * filters with `withoutHeldNodes` before calling — see the marquee.
   */
  setSelection: (selection: Selection) => void;
  setHovered: (hovered: Hovered | undefined) => void;
  setGesture: (gesture: Gesture) => void;
  setComparisonPosition: (logPosition: number | undefined) => void;
  /** What the room says, and this client's place in it. Re-gates the selection. */
  setLocks: (locks: ReadonlyMap<string, string>, selfConnectionId: string | null) => void;
  /**
   * The room refused this client's claim on a node it had already selected —
   * two people clicked within a round trip of each other. Give the node back.
   *
   * The pre-check in `setSelection` catches every case the client could already
   * see; this is the one it could not.
   *
   * Takes no holder: the answer to a claim is only ever "no", and by the time
   * one arrives the `locks` broadcast that granted it to somebody else usually
   * has too — so the same map every other refusal reads is the best source
   * there is. When it has not arrived yet, nobody is named, which is a case the
   * frame already has to handle for a viewer.
   */
  claimRefused: (nodeId: string) => void;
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
    locks: new Map(),
    selfConnectionId: null,
    selectionRefusal: null,

    setCamera: (next) => set({ camera: next }),
    setTrafficFactor: (factor) => set({ trafficFactor: Math.max(0, factor) }),
    setCostRate: (rate) => set({ costRate: rate !== undefined && rate < 0 ? 0 : rate }),
    setRunning: (running) => set({ isRunning: running }),
    setSelection: (selection) =>
      set((state) => {
        const gated = withoutHeldNodes(selection, state.locks, state.selfConnectionId);
        return {
          selection: gated.selection,
          ...(gated.refusedBy === null ? {} : refusalOf(state, gated.refusedBy)),
        };
      }),
    setHovered: (hovered) => set({ hovered }),
    setGesture: (next) => set({ gesture: next }),
    setComparisonPosition: (logPosition) => set({ comparisonPosition: logPosition }),
    setLocks: (locks, selfConnectionId) =>
      set((state) => {
        /*
         * Re-gated, because a lock can arrive for something already selected.
         *
         * Not the ordinary case — you hold what you have selected, so nobody
         * else can take it — but a reconnect drops every lock this client held,
         * and whoever asked next was granted it while this one still had it on
         * screen. Announced rather than dropped in silence: a selection that
         * disappears on its own needs the sentence that explains it.
         */
        const gated = withoutHeldNodes(state.selection, locks, selfConnectionId);
        return {
          locks,
          selfConnectionId,
          selection: gated.selection,
          ...(gated.refusedBy === null ? {} : refusalOf(state, gated.refusedBy)),
        };
      }),
    claimRefused: (nodeId) =>
      set((state) => {
        if (!state.selection.nodes.has(nodeId)) return {};
        const nodes = new Set(state.selection.nodes);
        nodes.delete(nodeId);
        return {
          selection: { nodes, edges: state.selection.edges, groups: state.selection.groups },
          ...refusalOf(state, state.locks.get(nodeId) ?? null),
        };
      }),
  }));
}

/** One more refusal than there was, so a listener keyed on the count fires. */
const refusalOf = (
  state: InteractionState,
  holderConnectionId: string | null,
): Pick<InteractionState, "selectionRefusal"> => ({
  selectionRefusal: {
    holderConnectionId,
    occurrence: (state.selectionRefusal?.occurrence ?? 0) + 1,
  },
});

/** Shift-click semantics, kept here so the controls do not reimplement it. */
export const toggledNode = (selection: Selection, id: string): Selection => {
  const nodes = new Set(selection.nodes);
  if (!nodes.delete(id)) nodes.add(id);
  return { nodes, edges: selection.edges, groups: selection.groups };
};
