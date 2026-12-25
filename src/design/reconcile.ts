import { applyCommand } from "kzkt/design/commands";
import {
  buildEmptyDirtySet,
  buildWholeDesignDirtySet,
  type DirtySet,
  mergeDirty,
} from "kzkt/design/dirty-set";

import { pendingHistory } from "./store";

import type {
  DesignSeed,
  DesignStoreState,
  PersistedRow,
  RequestClassStep,
  ReversalTarget,
} from "./store";
import type { Design } from "kzkt/design/design";
import type { HistoryEntry, LabelledCommand } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Reconciling what this client believes with what the server said: take the
 * state and one thing that arrived, return the patch it implies or `null` for
 * nothing to do. Pure, so the subtlest logic in the document can be read and
 * tested without a store.
 *
 * The type-only import back from `store.ts` is a cycle TypeScript erases.
 */

/** How far the log is durable, after a save returns the positions it assigned. */
export const persistedPatch = (
  state: DesignStoreState,
  rows: readonly PersistedRow[],
): Partial<DesignStoreState> | null => {
  if (rows.length === 0) return null;

  const highest = rows.reduce((most, row) => Math.max(most, row.logPosition), 0);
  return { persistedThrough: Math.max(state.persistedThrough, highest) };
};

/**
 * The patch that adopts a document from the server wholesale. Everything
 * provisional goes, because the stacks point at positions this log does not
 * have and the previews were never ours.
 *
 * Never `null`: this replaces rather than reconciles, and the caller has
 * already decided the server is ahead.
 */
export const reseededPatch = (
  state: DesignStoreState,
  design: Design,
  workload: WorkloadInput,
  seed?: DesignSeed,
): Partial<DesignStoreState> => {
  // Absent means a document whose log starts here, which is the same rule
  // `createDesignStore` applies — one place decides what "no seed" means.
  const { base, basePosition, history } = seed ?? { base: design, basePosition: 0, history: [] };

  return {
    design,
    workload,
    basePosition,
    history,
    persistedThrough: history.at(-1)?.logPosition ?? basePosition,
    /*
     * The seed's own base, NOT the incoming design.
     *
     * `basePosition` is the position OF `base`, so pairing that number with the
     * current document would make `designAt` replay forward from the wrong end
     * and hand back a wrong design for every position but the tip. Latent for
     * as long as `reseed` had no caller, which is most of its life.
     */
    base,
    undoable: [],
    redoable: [],
    coalesceKey: undefined,
    dirty: mergeDirty(buildWholeDesignDirtySet(state.design), buildWholeDesignDirtySet(design)),
  };
};

/** Where an edit stands in undo and redo. */
export interface ReversalPlace {
  /** `none` for an edit that undo passes over, such as a new title. */
  stack: "undo" | "redo" | "none";
  requestClasses?: RequestClassStep | undefined;
  /** What undo and redo call it: the undo of an edit is an entry too, with a label of its own. */
  editLabel?: string;
}

/** An edit to make again. One that names no place is the next one to undo. */
export interface ReplayedEdit extends LabelledCommand {
  reversal?: ReversalPlace;
}

const toPlace = ({ editLabel, requestClasses }: ReversalTarget) => ({ editLabel, requestClasses });

export const findReversalPlace = (
  { undoable, redoable }: Pick<DesignStoreState, "undoable" | "redoable">,
  logPosition: number,
): ReversalPlace => {
  const isEntry = (target: ReversalTarget) => target.logPosition === logPosition;
  const toUndo = undoable.find(isEntry);
  if (toUndo !== undefined) return { ...toPlace(toUndo), stack: "undo" };
  const toRedo = redoable.find(isEntry);
  if (toRedo !== undefined) return { ...toPlace(toRedo), stack: "redo" };
  return { stack: "none" };
};

/** What a rebase kept, and what the newer document had no room for. */
export interface RebaseOutcome {
  patch: Partial<DesignStoreState>;
  /** Unsaved edits that still applied, oldest first — by label. */
  replayed: string[];
  /** Unsaved edits the newer document could not take, oldest first. */
  dropped: string[];
}

/**
 * The entries that still have an effect. An undo or a redo cancels the entry it reverses when that
 * entry is in the list, and itself with it. An edit then its undo leaves nothing, and an edit, its
 * undo and the redo leave the redo.
 */
export const removeCancelledEntries = (entries: readonly HistoryEntry[]): HistoryEntry[] =>
  entries.reduce<HistoryEntry[]>(
    (live, entry) =>
      live.some((kept) => kept.logPosition === entry.undoesLogPosition)
        ? live.filter((kept) => kept.logPosition !== entry.undoesLogPosition)
        : [...live, entry],
    [],
  );

export const rebasedPatch = (
  state: DesignStoreState,
  design: Design,
  workload: WorkloadInput,
  seed?: DesignSeed,
): RebaseOutcome => {
  const edits = removeCancelledEntries(pendingHistory(state)).map((entry) => ({
    ...entry,
    reversal: findReversalPlace(state, entry.logPosition),
  }));
  return replayedPatch(state, design, workload, edits, seed);
};

/**
 * The same replay, over edits the caller supplies instead of the ones this session happens to be
 * holding. Still entries rather than bare commands, and still clockless: `createdAt` is the clock of the
 * dispatching client, so only the store, which is injected a `now`, stamps one.
 */
export const replayedPatch = (
  state: DesignStoreState,
  design: Design,
  workload: WorkloadInput,
  edits: readonly (HistoryEntry & Pick<ReplayedEdit, "reversal">)[],
  seed?: DesignSeed,
): RebaseOutcome => {
  const reseeded = reseededPatch(state, design, workload, seed);
  if (edits.length === 0) return { patch: reseeded, replayed: [], dropped: [] };

  const {
    dirty: seededDirty = buildEmptyDirtySet(),
    history: seededHistory = [],
    persistedThrough: seededThrough = 0,
  } = reseeded;

  const replay = edits.reduce<{
    design: Design;
    dirty: DirtySet;
    history: HistoryEntry[];
    undoable: ReversalTarget[];
    redoable: ReversalTarget[];
    replayed: string[];
    dropped: string[];
  }>(
    // The rest of an entry, a snapshot and what it undid, is about the log that it leaves.
    (current, { reversal = { stack: "undo" }, createdAt, command, label }) => {
      const entry = { createdAt, command, label };
      try {
        const applied = applyCommand(current.design, entry.command);
        const logPosition = seededThrough + current.replayed.length + 1;
        const { stack, requestClasses, editLabel = entry.label } = reversal;
        const target: ReversalTarget = {
          logPosition,
          editLabel,
          ...(requestClasses && { requestClasses }),
        };

        return {
          design: applied.design,
          dirty: mergeDirty(current.dirty, applied.dirty),
          history: [...current.history, { ...entry, logPosition }],
          undoable: stack === "undo" ? [...current.undoable, target] : current.undoable,
          redoable: stack === "redo" ? [...current.redoable, target] : current.redoable,
          replayed: [...current.replayed, entry.label],
          dropped: current.dropped,
        };
      } catch (error) {
        console.warn(`rebase: "${entry.label}" no longer applies —`, error);
        return { ...current, dropped: [...current.dropped, entry.label] };
      }
    },
    {
      design,
      dirty: seededDirty,
      history: [],
      undoable: [],
      redoable: [],
      replayed: [],
      dropped: [],
    },
  );

  return {
    patch: {
      ...reseeded,
      design: replay.design,
      dirty: replay.dirty,
      history: [...seededHistory, ...replay.history],
      // Replayed work is this client's own, so it stays undoable. An older redo does not survive: it
      // pointed at positions this log never had.
      undoable: replay.undoable,
      redoable: replay.redoable,
    },
    replayed: replay.replayed,
    dropped: replay.dropped,
  };
};
