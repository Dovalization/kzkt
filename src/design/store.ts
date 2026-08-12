import { createStore, type StoreApi } from "zustand/vanilla";

import {
  applyCommand,
  applyCommands,
  claimedNodesOf,
  type DirtySet,
  emptyDirty,
  mergeDirty,
  wholeDesignDirty,
} from "@/design/commands";

import { normaliseParamCommand } from "./param-command";

import type { Design } from "@/design/design";
import type { Command, HistoryEntry } from "@/design/history";
import type { ComponentDef } from "@/registry/component";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * A command Postgres has taken, with the position it gave it.
 *
 * Declared here rather than imported from `@/realtime/message` so this context
 * stays ignorant of the socket: the relay's `PersistedEntry` is structurally
 * this, and the direction of knowledge is the same one `RemoteCursor` takes —
 * the layer that owns the document defines what it will accept, and the seam
 * in `components/canvas/` does the joining.
 */
/**
 * What a save assigned, before it is paired with the ref it was relayed under.
 *
 * Declared here rather than imported from `design/storage/history.ts`, which is
 * `server-only` and cannot be reached from a store that runs in the browser.
 */
export type PersistedRow = Pick<PersistedCommand, "logPosition" | "createdAt">;

export interface PersistedCommand {
  /** The sender's id for the live relay this confirms. */
  ref: string;
  command: Command;
  label: string;
  logPosition: number;
  createdAt: string;
}

/**
 * The document, its history, and what the renderer still owes a repaint.
 *
 * Built on `createStore` from `zustand/vanilla` rather than `create`, which
 * returns a React hook. A document layer that exports a hook cannot be driven
 * without React, and headless mutability is the invariant this layer exists to
 * hold — it is what lets the reducer, autosave and eventually a CLI or a test
 * corpus all drive the same document. React binds at the edge, with
 * `useStore(store, selector)` inside `components/`.
 */

/**
 * The log is append-only, and undo appends to it.
 *
 * Undo used to be `cursor -= 1` over a replayed log. It is now an ordinary
 * `Command` — the inverse — appended like any other, which is what
 * `docs/MILESTONE-15.md` is about: the old shape had no wire representation for
 * a second editor to receive, and `history.slice(0, cursor + 1)` erased a
 * co-editor's commands the moment you undid and then typed.
 *
 * Replay survives, just not as undo's mechanism. `designAt` still reconstructs
 * any point for the timeline, and undo itself replays once — to the position
 * before the entry it is reversing, which is where that entry's inverse is
 * computable from. Snapshots bound both.
 */
const SNAPSHOT_INTERVAL = 50;

export interface DispatchOptions {
  /**
   * Folds this command into the previous entry when it carries the same key —
   * how a drag stays one undo. Minted per gesture by the caller, so two drags
   * of the same node never merge.
   *
   * Only sound for commands that state a result rather than a change: the
   * folded entry keeps the newest command and drops the ones before it, so
   * replaying it has to land in the same place. Every arm of `Command` is
   * absolute today — `move` names a position, `setReplicas` names a count — and
   * a relative one would have to opt out of this.
   */
  coalesceKey?: string;
}

/**
 * An entry a press of undo or redo would reverse.
 *
 * Two fields rather than a bare position because the label has to survive the
 * chain: undoing entry 4 appends entry 7, and redoing THAT appends entry 9, all
 * three about one edit the person made once. Carrying the original edit's label
 * along keeps every one of them reading "…scaled api to 4" instead of
 * accumulating a prefix per press.
 */
export interface ReversalTarget {
  logPosition: number;
  editLabel: string;
}

export interface DesignStoreState {
  /** Where replay starts. Only `load` replaces it. */
  base: Design;
  /**
   * The log position `base` corresponds to — `0` for a document whose history
   * starts at the beginning, and the position before `history[0]` for one seeded
   * with a window of a longer persisted log (`docs/MILESTONE-16.md`).
   *
   * The window exists to bound the PAGE PAYLOAD, not the edit loop: a seeded
   * entry serialises to ~146 bytes, so a ten-thousand-entry log is 1.4 MB into
   * every load, against 29 KB for a window of two hundred. Dispatch itself does
   * not care — the array copy is pointers, measured at 0.0067 ms per dispatch
   * even at five thousand entries. An earlier draft of this comment claimed the
   * opposite and was wrong; `docs/MILESTONE-16.md` has the numbers.
   *
   * The cost of having one is that `history[0]` is no longer position 1, so
   * every place that turned an index into a position has to go through this
   * instead of assuming.
   */
  basePosition: number;
  design: Design;
  /**
   * Saved alongside the design but deliberately not part of it, so diffing two
   * topologies under one workload and one topology under two workloads are both
   * ordinary operations rather than surgery. No `Command` touches it — editing
   * the traffic model is not editing the design.
   */
  workload: WorkloadSpec;
  /** Append-only. Nothing here truncates it, and no position is ever reused. */
  history: HistoryEntry[];
  /**
   * What undo and redo would reverse next, most recent last.
   *
   * The classic pair of stacks, holding log positions rather than commands —
   * which entries are in force is a question about this session and this
   * person, not about the document, and keeping them out of `history` is what
   * lets the log stay append-only. `redoable` empties on an ordinary edit,
   * which is how redo is discarded without anything being deleted.
   *
   * Derivable from the log instead, by following `undoesLogPosition` — and
   * deliberately not derived, because reproducing exactly today's behaviour
   * that way needs an entry's polarity, the set of entries not reversed by a
   * live reversal, and a scan of the trailing run to know a new edit buried the
   * redo branch. Three concepts to answer what two arrays answer directly. The
   * one thing derivation would buy is undo surviving a reload, which nothing
   * has today; Phase 16 can derive it then if it wants it.
   */
  undoable: ReversalTarget[];
  redoable: ReversalTarget[];
  /**
   * The highest log position the server is known to hold. Everything after it
   * is what the next save has to send.
   *
   * Advanced by `markPersisted` once a write comes back, never optimistically:
   * a failed save has to leave its entries pending, or they are lost from the
   * record while still being in the document.
   */
  persistedThrough: number;
  /** The key of the last dispatch, for folding a gesture into one entry. */
  coalesceKey: string | undefined;
  /** Accumulates across dispatches until the renderer takes it. */
  dirty: DirtySet;

  /**
   * Fixed for the store's lifetime — a viewer's role, threaded in once at
   * creation from the server-computed `designRoleFor`. `dispatch`/`undo`/
   * `redo`/`setWorkload` all no-op under it rather than the UI hiding every
   * control that would call them: a stray dispatch from anywhere in the
   * tree stays inert, which hiding controls alone cannot promise.
   */
  readOnly: boolean;
  /**
   * Who holds which node, pushed in by the realtime seam — `entityId` to the
   * `connectionId` holding it. Empty for a design with no room, which is every
   * scenario and every solo board.
   */
  locks: Map<string, string>;
  /** This client's own connection, so its own locks read as available. */
  selfConnectionId: string | null;
  /** Replace what the room says about locks. */
  setLocks: (locks: Map<string, string>, selfConnectionId: string | null) => void;
  /**
   * Set whenever a gated method above is rejected for being read-only — a
   * signal for a React-layer listener to show, e.g. a toast, not a value this
   * store interprets itself. Deliberately not a toast call from in here: this
   * module has to stay driveable with no React and no UI library mounted at
   * all (headless tests, a future CLI), so it can describe a rejection but
   * never decide how one is shown. `occurrence` counts rejections rather than
   * flagging one, so the same label rejected twice in a row is still two
   * distinct events a `useEffect` keyed on it will fire for. Not a position in
   * anything — it exists only to be unequal to the previous value.
   */
  readOnlyRejection: { label: string; occurrence: number } | null;

  dispatch: (command: Command, label: string, options?: DispatchOptions) => void;
  undo: () => void;
  redo: () => void;
  setWorkload: (workload: WorkloadSpec) => void;
  /**
   * Everything up to `logPosition` is now on the server. Monotonic — a save
   * that lands out of order cannot walk it backwards and re-send entries that
   * are already written.
   */
  /**
   * Record what a save assigned, and hand the relay what to report.
   *
   * Takes the ROWS rather than a tip because `createdAt` is Postgres's, and a
   * peer filing an entry needs the same timestamp a reload would show.
   */
  markPersisted: (rows: readonly PersistedRow[]) => void;
  /**
   * The entries the last save persisted, paired with the refs they were
   * relayed under. Read by the realtime seam and by nothing else.
   *
   * A field rather than a callback because `RealtimeProvider` mounts INSIDE
   * `DesignProvider` — the document cannot call outward to a store that does
   * not exist yet, so the seam subscribes inward instead.
   */
  lastPersisted: PersistedCommand[];
  /**
   * Replace the document and its log wholesale, keeping camera and selection.
   *
   * The recovery of last resort: a resume gap wider than the replay buffer, or
   * a save refused as stale against a log too far ahead to rebase onto. Unsaved
   * local work does not survive, which is why it is the fallback rather than
   * the first answer.
   */
  reseed: (design: Design, basePosition: number, history: HistoryEntry[]) => void;
  /**
   * Somebody else's command, relayed into this document
   * (`docs/MILESTONE-17.md`).
   *
   * Deliberately not `dispatch`, for two reasons that both bite. A dispatch
   * would send it straight back out to the room it just came from. And it
   * would put a stranger's edit on this client's undo stack, where Ctrl+Z
   * would take back work that is not yours — which is precisely the personal
   * /shared split Phase 16 drew and this phase inherits.
   *
   * The position comes from the relay, because that is the only order two
   * clients agree on; it is not this client's to assign.
   */
  /**
   * Somebody else's edit, applied at once and held UNLOGGED under `ref`.
   *
   * The liveness half of step 2.5's split. It has no `logPosition` yet — that
   * exists only once its writer's save lands — so it cannot go into `history`,
   * which must stay dense and ordered for `designAt` to slice it.
   *
   * The consequence, stated where it can bite: while a preview is outstanding,
   * `design` is `base + history + previews` and `designAt(tip)` is only the
   * first two. An undo therefore computes its inverse against a document
   * missing somebody's in-flight edit. That is safe exactly when the two touch
   * different entities — which is what step 5's locks guarantee and step 4
   * alone does not.
   */
  applyRemotePreview: (ref: string, command: Command, label: string) => void;
  /**
   * File persisted entries into the log at the positions Postgres gave them,
   * applying any that were never previewed.
   */
  confirmRemote: (entries: readonly PersistedCommand[]) => void;
  /** Replace the document. History does not survive, because it would not apply. */
  load: (design: Design, workload?: WorkloadSpec) => void;
  /**
   * Remote edits applied to `design` but not yet in `history`, oldest first.
   *
   * Keyed by the sender's `ref` so the `persisted` that follows can find them.
   * Never this client's own commands: those are logged the moment they are
   * dispatched, and their echo is recognised and ignored.
   */
  pendingRemote: { ref: string; command: Command; label: string }[];
  /**
   * Refs this client minted, for entries it has not seen persisted yet.
   *
   * The relay publishes to the whole channel and filters only cursors by
   * sender, so your own command comes back to you. This is how it is
   * recognised — it is already in `history` from the dispatch that sent it, and
   * applying it again would double every edit you make.
   */
  ownRefs: Map<string, number>;
  /** Read and clear together, so a dispatch between the two cannot be lost. */
  takeDirty: () => DirtySet;
}

export type DesignStore = StoreApi<DesignStoreState>;

export interface DesignStoreOptions {
  /** Injected because `HistoryEntry.createdAt` is a clock, and a clock in a test is a flake. */
  now?: () => string;
  /**
   * Mints the id a command is relayed under. Injected for the same reason `now`
   * is — `crypto.randomUUID()` in a test is a flake wearing a different hat.
   */
  newRef?: () => string;
  /** Defaults `false` — every caller but a viewer-role design page. */
  readOnly?: boolean;
  /**
   * Handed in rather than loaded, the way every other definition in this app
   * is — and needed only to resolve a param's default, which is what tells a
   * `setParam` carrying that default apart from one carrying a real value
   * (`normaliseParamCommand`).
   *
   * Absent means no normalisation: a `setParam` records exactly what it was
   * given. That is the pre-Phase-15 behaviour and it is a real degradation
   * rather than a nicety — a caller omitting this can write a resolved default
   * into a design. Production supplies it; a test that cares about sparseness
   * has to as well.
   */
  components?: ReadonlyMap<string, ComponentDef>;
  /**
   * A window of the design's persisted log, and the design it starts from
   * (`historyWindow`). Absent means a document whose history starts here —
   * a fresh design, a scenario, a test.
   *
   * `design` is still whatever `createDesignStore` was handed: the `design`
   * column stays authoritative for what the document IS, and the log is the
   * record of how it got there. They agree because they are written together.
   */
  seed?: {
    base: Design;
    basePosition: number;
    history: HistoryEntry[];
  };
}

/**
 * The design as it stood after the entry at `logPosition`.
 *
 * `state.basePosition` is the floor: that position is `base` itself, and
 * anything earlier is outside the window this store holds and comes back as
 * `base` rather than as a wrong answer. Callers generate positions from
 * `basePosition` upward, so the clamp is a guard rather than a path.
 *
 * `snapshot` holds the design AFTER its own entry's command, so replay starts at
 * the snapshot and applies everything strictly after it. Stating this matters:
 * the schema does not say which side it falls on, and reading it the other way
 * puts every replayed design one command behind. **The persisted log uses the
 * opposite convention**, for a reason `design/storage/history.ts` gives — the
 * two never meet, because a seeded window arrives as a resolved `Design`.
 *
 * Takes the three fields it reads rather than the whole store, so a caller with
 * a `base` and a `history` from anywhere — a saved design, a test — can use it.
 * The timeline reads every point at once; undo reads exactly one, the position
 * before the entry it is reversing.
 */
export const designAt = (
  state: Pick<DesignStoreState, "base" | "history" | "basePosition">,
  logPosition: number,
): Design => {
  const applied = state.history.slice(0, Math.max(0, logPosition - state.basePosition));
  // `findLastIndex` is ES2023 and this project's lib is ES2022. Bumping the
  // baseline for one method would quietly admit `toSorted` and friends too,
  // which is a browser-support decision rather than a convenience.
  const snapshotIndex = applied.reduce(
    (latest, entry, index) => (entry.snapshot === undefined ? latest : index),
    -1,
  );
  const start = applied[snapshotIndex]?.snapshot ?? state.base;
  const since = applied.slice(snapshotIndex + 1).map((entry) => entry.command);

  return applyCommands(start, since).design;
};

/**
 * The patch that files one persisted entry, making room for local work that
 * outran it — or `null` when there is nothing to do.
 *
 * Pure and module-level so the renumbering can be read and tested without a
 * store, and so `createDesignStore` stays inside its size budget.
 *
 * The renumbering is the part worth reading. Local positions are provisional:
 * a dispatch numbers its entry from what this client believes the tip is, and
 * two people editing at once both believe the same thing. When somebody
 * else's edit lands at the position mine assumed, mine move up behind it.
 *
 * That is a rebase of NUMBERS, not of content — the commands themselves
 * commute, which is what step 5's locks are for. It is also what keeps
 * `expectedTip` correct: after this, `pendingHistory` starts one past what
 * the server actually holds, so the next save is not spuriously stale.
 */
const confirmedPatch = (
  state: DesignStoreState,
  entry: PersistedCommand,
): Partial<DesignStoreState> | null => {
  // Mine. A save that succeeded proves the position I assumed was right —
  // `expectedTip` would have refused it otherwise — so `markPersisted` has
  // already done everything there is to do.
  if (state.ownRefs.has(entry.ref)) return null;

  const wasPreviewed = state.pendingRemote.some((each) => each.ref === entry.ref);
  const pendingRemote = state.pendingRemote.filter((each) => each.ref !== entry.ref);

  // Already logged: a resume overlaps whatever arrived live during the gap.
  if (entry.logPosition <= state.persistedThrough) {
    return { pendingRemote };
  }

  try {
    // Applied only if no preview did. A resume, or a client that joined
    // between somebody's relay and their save, never saw the live frame.
    const applied = wasPreviewed
      ? { design: state.design, dirty: state.dirty }
      : (() => {
          const result = applyCommand(state.design, entry.command);
          return { design: result.design, dirty: mergeDirty(state.dirty, result.dirty) };
        })();

    const persistedCount = state.persistedThrough - state.basePosition;
    const shift = entry.logPosition - state.persistedThrough;
    const renumber = <TTarget extends { logPosition: number }>(target: TTarget): TTarget =>
      target.logPosition > state.persistedThrough
        ? { ...target, logPosition: target.logPosition + shift }
        : target;

    return {
      design: applied.design,
      dirty: applied.dirty,
      pendingRemote,
      history: [
        ...state.history.slice(0, persistedCount),
        {
          logPosition: entry.logPosition,
          createdAt: entry.createdAt,
          command: entry.command,
          label: entry.label,
        },
        // A moved entry keeps its snapshot: that snapshot is the design AFTER
        // its own command, which is a fact about the command and not about
        // the number in front of it.
        ...state.history.slice(persistedCount).map(renumber),
      ],
      persistedThrough: entry.logPosition,
      // The stacks point at positions, so they move with them.
      undoable: state.undoable.map(renumber),
      redoable: state.redoable.map(renumber),
      // And so do the refs — they are how a save reports which edit each
      // position belongs to, so a ref left pointing at the old number would
      // make the relay name somebody else's entry.
      ownRefs: new Map(
        [...state.ownRefs].map(([ref, at]) => [ref, at > state.persistedThrough ? at + shift : at]),
      ),
    };
  } catch (error) {
    console.error(`confirmRemote: "${entry.label}" did not apply —`, error);
    return null;
  }
};

/**
 * Keeps a workload pointing at a node that exists.
 *
 * Returns the same object when every source still resolves, so an untouched
 * workload keeps its identity rather than being rebuilt on every load — which
 * is what the autosave subscription tests to decide whether to write.
 */
const repointedWorkload = (workload: WorkloadSpec, design: Design): WorkloadSpec => {
  const known = new Set(design.nodes.map((node) => node.id));
  if (workload.segments.every((each) => known.has(each.source))) return workload;

  const fallback = design.nodes[0]?.id;
  if (!fallback) return workload;

  return {
    ...workload,
    segments: workload.segments.map((each) =>
      known.has(each.source) ? each : { ...each, source: fallback },
    ),
  };
};

export function createDesignStore(
  initial: Design,
  initialWorkload: WorkloadSpec,
  options: DesignStoreOptions = {},
): DesignStore {
  const now = options.now ?? (() => new Date().toISOString());
  const newRef = options.newRef ?? (() => crypto.randomUUID());
  const readOnly = options.readOnly ?? false;
  const { components, seed } = options;

  /**
   * The command a dispatch should actually put in the log, or `null` for an
   * edit that turns out to change nothing.
   *
   * Only `setParam` is ever rewritten, and only to keep params sparse — see
   * `normaliseParamCommand`, which owns the reasoning and stays pure by taking
   * the spec rather than looking it up.
   */
  const commandToLog = (command: Command, design: Design): Command | null => {
    if (command.op !== "setParam") return command;

    const node = design.nodes.find((each) => each.id === command.nodeId);
    const component = node ? components?.get(node.component) : undefined;
    const spec = component?.params.find((each) => each.key === command.key);

    return normaliseParamCommand(command, spec, design);
  };

  /**
   * Where the next entry goes. The tip of the window plus one, falling back to
   * `basePosition` for a store whose window is empty — which is every fresh
   * document, and cannot happen for a seeded one, since a design with a
   * persisted log always has at least one entry in its window.
   */
  const nextPosition = (state: DesignStoreState): number =>
    (state.history.at(-1)?.logPosition ?? state.basePosition) + 1;

  return createStore<DesignStoreState>()((set, get) => {
    /**
     * An edit that did not happen, and the one line saying why.
     *
     * One function for both refusals rather than two that differ by a string.
     * `readOnly` and "somebody else holds this node" are the same event to
     * everyone downstream — the frame renders them identically — and a second
     * channel would be a second thing to remember to render.
     */
    const refuse = (label: string, because: string) => {
      console.warn(`${label}: ignored — ${because}`);
      set((state) => ({
        readOnlyRejection: {
          label,
          occurrence: (state.readOnlyRejection?.occurrence ?? 0) + 1,
        },
      }));
    };

    const rejectReadOnly = (label: string) => {
      refuse(label, "this design is read-only");
    };

    /**
     * Undo and redo, which are one operation in two directions: take the entry
     * on top of a stack, append its inverse to the log, and move it to the
     * other stack.
     *
     * Uniform because a redo reverses the UNDO entry rather than re-applying
     * the original command. That keeps every entry named by at most one later
     * one, so `undoesLogPosition` stays a chain rather than a set — and it
     * means pressing undo after a redo needs no special case, because the redo
     * entry is just another entry sitting on top of the undo stack.
     */
    const reverseTopOf = (direction: "undo" | "redo") => {
      const state = get();
      if (state.readOnly) {
        rejectReadOnly(direction);
        return;
      }

      const isUndo = direction === "undo";
      const taken = isUndo ? state.undoable : state.redoable;
      const target = taken.at(-1);
      if (!target) return;

      // Positions run consecutively from `basePosition + 1`, so an index is a
      // position minus the window's offset. The guard is what
      // `noUncheckedIndexedAccess` asks for, not a case that arises — an undo
      // stack only ever names entries this store is holding.
      const entry = state.history[target.logPosition - state.basePosition - 1];
      if (!entry) return;

      // An inverse is computed from the state its command was applied to, so
      // this replays to the position before the entry — the same replay the
      // cursor-based undo did, bounded by the same snapshots. Deliberately not
      // remembered at dispatch time instead: a stack holding commands is the
      // ad-hoc inverse stack invariant 8 warns about, and this way the log
      // stays the only place a command lives.
      const { inverse } = applyCommand(designAt(state, target.logPosition - 1), entry.command);
      const result = applyCommand(state.design, inverse);

      const logPosition = nextPosition(state);
      const appended: HistoryEntry = {
        logPosition,
        createdAt: now(),
        command: inverse,
        label: `${isUndo ? "undid" : "redid"} ${target.editLabel}`,
        undoesLogPosition: target.logPosition,
        ...(logPosition % SNAPSHOT_INTERVAL === 0 ? { snapshot: result.design } : {}),
      };

      const remaining = taken.slice(0, -1);
      const grown: ReversalTarget[] = [
        ...(isUndo ? state.redoable : state.undoable),
        { logPosition, editLabel: target.editLabel },
      ];

      set({
        design: result.design,
        history: [...state.history, appended],
        undoable: isUndo ? remaining : grown,
        redoable: isUndo ? grown : remaining,
        // A gesture cannot fold across an undo — the entry it would fold into
        // is no longer the last thing that happened.
        coalesceKey: undefined,
        dirty: mergeDirty(state.dirty, result.dirty),
      });
    };

    const confirmOne = (entry: PersistedCommand): void => {
      const patch = confirmedPatch(get(), entry);
      if (patch !== null) set(patch);
    };

    return {
      base: seed?.base ?? initial,
      basePosition: seed?.basePosition ?? 0,
      design: initial,
      workload: initialWorkload,
      history: seed?.history ?? [],
      // Seeded entries came FROM the server, so they are the definition of
      // persisted. Undo stacks stay empty either way: the record survives a
      // reload, taking back your own edits does not (`docs/MILESTONE-16.md`).
      persistedThrough: seed?.history.at(-1)?.logPosition ?? seed?.basePosition ?? 0,
      pendingRemote: [],
      ownRefs: new Map(),
      lastPersisted: [],
      undoable: [],
      redoable: [],
      coalesceKey: undefined,
      dirty: emptyDirty(),
      readOnly,
      locks: new Map(),
      selfConnectionId: null,
      readOnlyRejection: null,

      dispatch: (command, label, options = {}) => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly(label);
          return;
        }

        /*
         * Somebody else is editing one of these nodes.
         *
         * Refused through the same path a read-only design uses, which is what
         * the gate settled: the store returns without touching the document and
         * records a rejection for the frame to render. A lock is that same
         * refusal with a narrower scope, so it needs no second mechanism.
         */
        const takenBy = claimedNodesOf(command).find((nodeId) => {
          const holder = state.locks.get(nodeId);
          return holder !== undefined && holder !== state.selfConnectionId;
        });
        if (takenBy !== undefined) {
          refuse(label, "somebody else is editing that node");
          return;
        }

        // Invariant 3, enforced at the one point every command passes through —
        // local today, and whatever a Phase 17 peer relays tomorrow.
        const logged = commandToLog(command, state.design);
        if (logged === null) return;

        try {
          const result = applyCommand(state.design, logged);

          // A drag is one edit, not forty. Without this a single node drag left
          // a history entry per frame, so undoing it took as many presses as
          // the drag took to make. The key is minted per gesture by the
          // caller, so two drags of the same node never fold into each other —
          // and undo clears it, so a gesture cannot span one.
          const isSameGestureAsLast =
            options.coalesceKey !== undefined && options.coalesceKey === state.coalesceKey;
          const folded = isSameGestureAsLast ? state.history.at(-1) : undefined;

          const kept = folded ? state.history.slice(0, -1) : state.history;
          const logPosition = folded?.logPosition ?? nextPosition(state);

          /*
           * One ref per LOG ENTRY, so a coalescing drag keeps the one it
           * started with.
           *
           * That is what lets the relay's throttle collapse forty frames of a
           * drag into one edit on everybody else's board: same ref, latest
           * payload wins. A ref per dispatch would relay forty separate
           * commands and file forty positions for an edit that is one.
           */
          const existingRef = folded
            ? [...state.ownRefs].find(([, at]) => at === logPosition)?.[0]
            : undefined;
          const ref = existingRef ?? newRef();

          const entry: HistoryEntry = {
            logPosition,
            createdAt: now(),
            command: logged,
            label,
            ...(logPosition % SNAPSHOT_INTERVAL === 0 ? { snapshot: result.design } : {}),
          };

          set({
            design: result.design,
            history: [...kept, entry],
            // Folding rewrites the entry undo already points at rather than
            // adding one, so the stack replaces its top instead of growing.
            undoable: [
              ...(folded ? state.undoable.slice(0, -1) : state.undoable),
              { logPosition, editLabel: label },
            ],
            // Editing after an undo discards what was undone — from the redo
            // stack, not from the log, which is the whole difference this
            // phase makes: nothing a co-editor did is deleted, it just stops
            // being what redo would reach for. A branching history is a real
            // design and not this one; it needs a way to show branches and
            // choose between them, and nobody asked for one.
            redoable: [],
            coalesceKey: options.coalesceKey,
            ownRefs:
              existingRef === undefined
                ? new Map(state.ownRefs).set(ref, logPosition)
                : state.ownRefs,
            dirty: mergeDirty(state.dirty, result.dirty),
          });
        } catch (error) {
          // A thrown `CommandError` means the caller dispatched a command that
          // does not hold against the current design — a stale reference from a
          // race, or a genuine bug, never a reachable domain outcome the way
          // `FixUnreachable` is (`fix-preview.tsx`). Loud rather than silent,
          // since a swallowed bug is worse than a visible one, but scoped to
          // this one dispatch rather than the whole page: the throw happens
          // before `set` above ever runs, so catching it here leaves the
          // document exactly as it was — nothing to roll back.
          console.error(`dispatch: "${label}" rejected —`, error);
        }
      },

      undo: () => {
        reverseTopOf("undo");
      },

      redo: () => {
        reverseTopOf("redo");
      },

      setWorkload: (workload) => {
        if (get().readOnly) {
          rejectReadOnly("change the traffic model");
          return;
        }
        set({ workload });
      },

      setLocks: (locks, selfConnectionId) => {
        set({ locks, selfConnectionId });
      },

      markPersisted: (rows) => {
        if (rows.length === 0) return;
        const state = get();

        // Pair each row with the ref its command was relayed under, so peers can
        // match the position to the edit they already applied.
        const persisted = rows.flatMap<PersistedCommand>((row) => {
          const entry = state.history.find((each) => each.logPosition === row.logPosition);
          const ref = [...state.ownRefs].find(([, at]) => at === row.logPosition)?.[0];
          return entry === undefined || ref === undefined
            ? []
            : [
                {
                  ref,
                  command: entry.command,
                  label: entry.label,
                  logPosition: row.logPosition,
                  createdAt: row.createdAt,
                },
              ];
        });

        const highest = rows.reduce((most, row) => Math.max(most, row.logPosition), 0);
        set({
          persistedThrough: Math.max(state.persistedThrough, highest),
          lastPersisted: persisted,
          // Their job is done: a ref only exists to tie a relay to the position
          // that follows it, and holding them would grow without bound.
          ownRefs: new Map([...state.ownRefs].filter(([, at]) => at > highest)),
        });
      },

      reseed: (design, basePosition, history) => {
        set({
          design,
          basePosition,
          history,
          persistedThrough: history.at(-1)?.logPosition ?? basePosition,
          base: design,
          // Everything provisional goes: the stacks point at positions this log
          // does not have, and the previews were never ours to keep.
          undoable: [],
          redoable: [],
          pendingRemote: [],
          ownRefs: new Map(),
          lastPersisted: [],
          coalesceKey: undefined,
          dirty: mergeDirty(wholeDesignDirty(get().design), wholeDesignDirty(design)),
        });
      },

      applyRemotePreview: (ref, command, label) => {
        const state = get();
        // Your own edit, come back around: the relay publishes to the whole
        // channel and only cursors are filtered by sender. It is already in
        // `history` from the dispatch that sent it.
        if (state.ownRefs.has(ref)) return;
        // Already previewed. A duplicate frame costs nothing to ignore and
        // replaying a relative command twice is not idempotent.
        if (state.pendingRemote.some((each) => each.ref === ref)) return;

        try {
          const result = applyCommand(state.design, command);

          set({
            design: result.design,
            pendingRemote: [...state.pendingRemote, { ref, command, label }],
            // No history entry and no undo stack: it has no position yet, and
            // it is not this client's work to take back.
            dirty: mergeDirty(state.dirty, result.dirty),
          });
        } catch (error) {
          // The two documents have diverged, which retrying cannot fix. Loud,
          // and scoped to the one command — the throw is before `set`.
          console.error(`applyRemotePreview: "${label}" did not apply —`, error);
        }
      },

      confirmRemote: (entries) => {
        for (const entry of entries) confirmOne(entry);
      },

      load: (design, workload) => {
        // A workload names its source node, so a design arriving from anywhere
        // else can leave that name pointing at nothing — and a dangling source
        // injects no traffic at all, which reads as a broken solver rather
        // than a broken reference. Re-point rather than refuse: the traffic
        // model is not the document, and losing it to a reload would be worse.
        //
        // Re-pointed whether the workload came WITH the design or was already
        // here. An incoming one used to be taken verbatim, which was safe only
        // while no incoming one existed: both storage paths now carry a workload,
        // so a design saved before a node was deleted arrives naming it.
        const incoming = workload ?? get().workload;

        set({
          workload: repointedWorkload(incoming, design),
          base: design,
          // A different document, so its log is a different log. Nothing here
          // is persisted until the first save assigns positions for it.
          basePosition: 0,
          design,
          history: [],
          persistedThrough: 0,
          undoable: [],
          redoable: [],
          pendingRemote: [],
          ownRefs: new Map(),
          lastPersisted: [],
          coalesceKey: undefined,
          // A whole document arriving means everything on screen is stale,
          // including whatever the outgoing design had drawn.
          dirty: mergeDirty(wholeDesignDirty(get().design), wholeDesignDirty(design)),
        });
      },

      takeDirty: () => {
        const { dirty } = get();
        set({ dirty: emptyDirty() });
        return dirty;
      },
    };
  });
}

export const canUndo = (state: DesignStoreState): boolean => state.undoable.length > 0;

export const canRedo = (state: DesignStoreState): boolean => state.redoable.length > 0;

/**
 * The entries a save still has to send, oldest first.
 *
 * Derived rather than kept as a second array: one number and a filter cannot
 * drift from the log, where a parallel list of pending entries could — and
 * "which of these has the server got" is exactly the question a stale second
 * copy would answer wrongly. Called once per debounced flush, not per edit.
 */
export const pendingHistory = (state: DesignStoreState): HistoryEntry[] =>
  state.history.filter((entry) => entry.logPosition > state.persistedThrough);

/**
 * Local edits the room has not been told about, with the refs to tell it under.
 *
 * The same set `pendingHistory` returns — an unsaved local entry is exactly an
 * un-relayed one — read through `ownRefs` so the seam does not have to know how
 * a ref is attached to an entry. Safe to call on every change: the relay drops
 * a ref whose payload has not moved, so re-offering the same list costs nothing.
 */
export const pendingRelay = (
  state: DesignStoreState,
): { ref: string; command: Command; label: string }[] =>
  pendingHistory(state).flatMap((entry) => {
    const ref = [...state.ownRefs].find(([, at]) => at === entry.logPosition)?.[0];
    return ref === undefined ? [] : [{ ref, command: entry.command, label: entry.label }];
  });
