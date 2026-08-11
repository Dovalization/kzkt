import { createStore, type StoreApi } from "zustand/vanilla";

import {
  applyCommand,
  applyCommands,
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
 * Undo replays; it does not invert.
 *
 * Every mutation is already a serialisable `Command`, so walking the log
 * backwards is a matter of replaying it from a known point — and the same log
 * then gives diff and run history for free. The usual alternative, a stack of
 * inverse operations, buys undo alone and has to grow an inverse for every
 * command that cascades. `removeNode` deleting its edges is the case that would
 * hurt: its inverse has to carry them.
 *
 * The cost is replay time, which snapshots bound.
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

export interface DesignStoreState {
  /** Where replay starts. Only `load` replaces it. */
  base: Design;
  design: Design;
  /**
   * Saved alongside the design but deliberately not part of it, so diffing two
   * topologies under one workload and one topology under two workloads are both
   * ordinary operations rather than surgery. No `Command` touches it — editing
   * the traffic model is not editing the design.
   */
  workload: WorkloadSpec;
  history: HistoryEntry[];
  /** Index of the last applied entry; `-1` is the base design. */
  cursor: number;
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
  /** Replace the document. History does not survive, because it would not apply. */
  load: (design: Design, workload?: WorkloadSpec) => void;
  /** Read and clear together, so a dispatch between the two cannot be lost. */
  takeDirty: () => DirtySet;
}

export type DesignStore = StoreApi<DesignStoreState>;

export interface DesignStoreOptions {
  /** Injected because `HistoryEntry.createdAt` is a clock, and a clock in a test is a flake. */
  now?: () => string;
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
}

/**
 * The design as it stood at any point in the log. `-1` is the base design.
 *
 * `snapshot` holds the design AFTER its own entry's command, so replay starts at
 * the snapshot and applies everything strictly after it. Stating this matters:
 * the schema does not say which side it falls on, and reading it the other way
 * puts every replayed design one command behind.
 *
 * Exported for the history timeline, which is what the log was built to make
 * cheap: undo has been the only caller since Phase 1, and a mechanism with one
 * consumer is indistinguishable from a mechanism that only does that one thing.
 * Takes the two fields it reads rather than the whole store, so a caller with a
 * `base` and a `history` from anywhere — a saved design, a test — can use it.
 */
export const designAt = (
  state: Pick<DesignStoreState, "base" | "history">,
  cursor: number,
): Design => {
  const applied = state.history.slice(0, cursor + 1);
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
  const readOnly = options.readOnly ?? false;
  const { components } = options;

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

  return createStore<DesignStoreState>()((set, get) => {
    /** The one place `readOnly` is reported — see `readOnlyRejection`'s own doc comment. */
    const rejectReadOnly = (label: string) => {
      console.warn(`${label}: ignored — this design is read-only`);
      set((state) => ({
        readOnlyRejection: {
          label,
          occurrence: (state.readOnlyRejection?.occurrence ?? 0) + 1,
        },
      }));
    };

    return {
      base: initial,
      design: initial,
      workload: initialWorkload,
      history: [],
      cursor: -1,
      coalesceKey: undefined,
      dirty: emptyDirty(),
      readOnly,
      readOnlyRejection: null,

      dispatch: (command, label, options = {}) => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly(label);
          return;
        }

        // A thrown `CommandError` means the caller dispatched a command that
        // does not hold against the current design — a stale reference from a
        // race, or a genuine bug, never a reachable domain outcome the way
        // `FixUnreachable` is (`fix-preview.tsx`). Loud rather than silent,
        // since a swallowed bug is worse than a visible one, but scoped to
        // this one dispatch rather than the whole page: the throw happens
        // before `set` below ever runs, so catching it here means
        // design/history/cursor are exactly what they were before this
        // dispatch was attempted — nothing to roll back.
        // Invariant 3, enforced at the one point every command passes through —
        // local today, and whatever a Phase 17 peer relays tomorrow.
        const logged = commandToLog(command, state.design);
        if (logged === null) return;

        try {
          const result = applyCommand(state.design, logged);

          // Editing after an undo discards what was undone. The alternative is
          // a history tree, which is a real design and not this one: it needs
          // a way to show branches and choose between them, and nobody asked to.
          const kept = state.history.slice(0, state.cursor + 1);

          // A drag is one edit, not forty. Without this a single node drag left
          // a history entry per frame, so undoing it took as many presses as
          // the drag took to make. The key is minted per gesture by the
          // caller, so two drags of the same node never fold into each other.
          const isSameGestureAsLast =
            options.coalesceKey !== undefined && options.coalesceKey === state.coalesceKey;
          // Nothing was discarded, so the entry about to be folded into is the
          // one the last dispatch wrote. After an undo it is not — that entry
          // is still ahead of the cursor, and folding into it would rewrite a
          // future the user stepped back from.
          const isAtHistoryTip = kept.length === state.history.length;
          const hasSomethingToFoldInto = kept.length > 0;

          const shouldFoldIntoPrevious =
            isSameGestureAsLast && isAtHistoryTip && hasSomethingToFoldInto;

          const base = shouldFoldIntoPrevious ? kept.slice(0, -1) : kept;
          const logPosition = base.length + 1;

          const entry: HistoryEntry = {
            logPosition,
            createdAt: now(),
            command: logged,
            label,
            ...(logPosition % SNAPSHOT_INTERVAL === 0 ? { snapshot: result.design } : {}),
          };

          set({
            design: result.design,
            history: [...base, entry],
            cursor: base.length,
            coalesceKey: options.coalesceKey,
            dirty: mergeDirty(state.dirty, result.dirty),
          });
        } catch (error) {
          console.error(`dispatch: "${label}" rejected —`, error);
        }
      },

      undo: () => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly("undo");
          return;
        }
        const undone = state.history[state.cursor];
        if (!undone) return;

        const previous = designAt(state, state.cursor - 1);

        set({
          design: previous,
          cursor: state.cursor - 1,
          // What an undo repaints is exactly what the command touched, so
          // re-applying it to the design underneath recovers the set. Cheaper
          // than carrying a dirty set on `HistoryEntry`, which is a persisted
          // schema type and has no business holding a rendering concern.
          dirty: mergeDirty(state.dirty, applyCommand(previous, undone.command).dirty),
        });
      },

      redo: () => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly("redo");
          return;
        }
        const next = state.history[state.cursor + 1];
        if (!next) return;

        const result = applyCommand(state.design, next.command);

        set({
          design: result.design,
          cursor: state.cursor + 1,
          dirty: mergeDirty(state.dirty, result.dirty),
        });
      },

      setWorkload: (workload) => {
        if (get().readOnly) {
          rejectReadOnly("change the traffic model");
          return;
        }
        set({ workload });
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
          design,
          history: [],
          cursor: -1,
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

export const canUndo = (state: DesignStoreState): boolean => state.cursor >= 0;

export const canRedo = (state: DesignStoreState): boolean =>
  state.cursor < state.history.length - 1;
