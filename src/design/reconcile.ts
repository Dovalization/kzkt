import { applyCommand } from "kzkt/design/commands";
import {
  buildEmptyDirtySet,
  buildWholeDesignDirtySet,
  type DirtySet,
  mergeDirty,
} from "kzkt/design/dirty-set";

import { pendingHistory } from "./store";

import type { DesignSeed, DesignStoreState, PersistedRow, ReversalTarget } from "./store";
import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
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

/**
 * The patch that adopts a newer server document WITHOUT throwing this client's
 * unsaved work away.
 *
 * `reseededPatch` is the destructive answer to the same question, and it was
 * the only one for as long as a stale save was recovered by reloading: the
 * newer document arrives, everything provisional goes, and whatever was made
 * since the last successful save is gone. The caller said so out loud —
 * "unsaved edits here are gone" — which is an odd thing for a document editor
 * to have to admit.
 *
 * A command is a value (invariant 8), so the non-destructive answer is to
 * REPLAY: seed to the server's document, then apply each unsaved command on
 * top, in the order it was made. What survives keeps its meaning — "set
 * replicas to six" means the same on a document somebody else has also
 * edited — and what cannot be replayed is REPORTED rather than swallowed,
 * because a command that vanishes quietly is the same failure in a politer
 * form.
 *
 * A dropped command does not stop the ones behind it. They are independent
 * edits that happen to share a queue, and refusing the rest because one
 * referred to a node somebody deleted would throw away work for no reason.
 *
 * Not a merge, and still not a CRDT. Two people editing the same node resolve
 * by whose write lands second, which is what the locks are for.
 */
export const rebasedPatch = (
  state: DesignStoreState,
  design: Design,
  workload: WorkloadInput,
  seed?: DesignSeed,
): RebaseOutcome => replayedPatch(state, design, workload, pendingHistory(state), seed);

/**
 * The same replay, over edits the caller supplies instead of the ones this
 * session happens to be holding.
 *
 * **Which is what stops the third answer depending on the tab.** `rebasedPatch`
 * replays `pendingHistory`, and a reload empties it — so after one, replaying
 * onto theirs is take-theirs wearing a different label. A changeset derived
 * from a merge base comes out of the repository rather than out of memory, and
 * survives the reload by not being remembered. Phase 39
 *
 * Still entries rather than bare commands, and still clockless: `createdAt` is
 * the dispatching client's, so stamping one here would need a clock in the one
 * module whose whole claim is that it has none. The store, which is injected a
 * `now`, is what turns a changeset into entries.
 */
export const replayedPatch = (
  state: DesignStoreState,
  design: Design,
  workload: WorkloadInput,
  edits: readonly HistoryEntry[],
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
    replayed: string[];
    dropped: string[];
  }>(
    (current, entry) => {
      try {
        const applied = applyCommand(current.design, entry.command);
        // Numbered from the tip the server actually has, not from the position
        // this entry used to hold — that number was provisional and is now
        // somebody else's.
        const logPosition = seededThrough + current.replayed.length + 1;

        return {
          design: applied.design,
          dirty: mergeDirty(current.dirty, applied.dirty),
          history: [...current.history, { ...entry, logPosition }],
          undoable: [...current.undoable, { logPosition, editLabel: entry.label }],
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
      // Replayed work is this client's own, so it stays undoable. Redo does
      // not survive: it pointed at positions this log never had.
      undoable: replay.undoable,
    },
    replayed: replay.replayed,
    dropped: replay.dropped,
  };
};
