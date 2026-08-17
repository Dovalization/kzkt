import {
  applyCommand,
  claimedNodesOf,
  type DirtySet,
  emptyDirty,
  mergeDirty,
  wholeDesignDirty,
} from "./commands";
import { designAt, localRefAt, pendingHistory } from "./store";

import type { Design } from "./design";
import type { HistoryEntry } from "./history";
import type {
  DesignSeed,
  DesignStoreState,
  PersistedCommand,
  PersistedRow,
  ReversalTarget,
} from "./store";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * Reconciling what this client believes with what the server said: take the
 * state and one thing that arrived, return the patch it implies or `null` for
 * nothing to do. Pure, so the subtlest logic in the document can be read and
 * tested without a store.
 *
 * The type-only import back from `store.ts` is a cycle TypeScript erases.
 */

/** The patch a save's returned rows produce: what is durable, and what to relay. */
export const persistedPatch = (
  state: DesignStoreState,
  rows: readonly PersistedRow[],
): Partial<DesignStoreState> | null => {
  if (rows.length === 0) return null;

  // Pair each row with the ref its command was relayed under, so peers can
  // match the position to the edit they already applied.
  const lastPersisted = rows.flatMap<PersistedCommand>((row) => {
    const entry = state.history.find((each) => each.logPosition === row.logPosition);
    const ref = localRefAt(state, row.logPosition);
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
  return {
    persistedThrough: Math.max(state.persistedThrough, highest),
    lastPersisted,
    // Their job is done: a ref only exists to tie a relay to the position that
    // follows it, and holding them would grow without bound.
    localRefs: new Map([...state.localRefs].filter(([, at]) => at > highest)),
  };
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
  workload: WorkloadSpec,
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
    pendingRemote: [],
    localRefs: new Map(),
    lastPersisted: [],
    coalesceKey: undefined,
    dirty: mergeDirty(wholeDesignDirty(state.design), wholeDesignDirty(design)),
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
  workload: WorkloadSpec,
  seed?: DesignSeed,
): RebaseOutcome => {
  const unsaved = pendingHistory(state);
  const reseeded = reseededPatch(state, design, workload, seed);
  if (unsaved.length === 0) return { patch: reseeded, replayed: [], dropped: [] };

  const {
    dirty: seededDirty = emptyDirty(),
    history: seededHistory = [],
    persistedThrough: seededThrough = 0,
  } = reseeded;

  const replay = unsaved.reduce<{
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

/**
 * The patch that takes back this client's unsaved edits to one node, or `null`
 * when there is nothing safe to take back.
 */
export const rollbackPatch = (
  state: DesignStoreState,
  nodeId: string,
): Partial<DesignStoreState> | null => {
  // The TRAILING run of my unsaved edits claiming this node: removing from the
  // middle would leave a hole in a log that has to stay dense for `designAt`.
  const unsaved = pendingHistory(state);
  const keep = unsaved.filter((entry) => !claimedNodesOf(entry.command).includes(nodeId));
  const trailing = unsaved.slice(keep.length);
  if (
    trailing.length === 0 ||
    trailing.some((entry) => !claimedNodesOf(entry.command).includes(nodeId))
  ) {
    // Somebody else's edit is interleaved with mine, so taking mine out would
    // renumber theirs. Left standing rather than half-done.
    if (trailing.length > 0) {
      console.warn(`rollbackDenied: "${nodeId}" is not the tail of this client's edits`);
    }
    return null;
  }

  try {
    /*
     * Newest first, each inverse computed against the document as it stood
     * before its own command — and the repaint set kept alongside the design,
     * because `applyCommand` returns both halves of the same walk.
     *
     * Taking only the design and sweeping the OUTGOING one for dirt instead
     * covers everything an inverse deletes and nothing an inverse restores: a
     * refused delete put the node back in the document and left it off the
     * screen. `undo` never had the bug, because it merges what the reducer
     * hands it.
     */
    const rolledBack = [...trailing].reverse().reduce<{ design: Design; dirty: DirtySet }>(
      (current, entry) => {
        const before = designAt(state, entry.logPosition - 1);
        const { inverse } = applyCommand(before, entry.command);
        const applied = applyCommand(current.design, inverse);
        return { design: applied.design, dirty: mergeDirty(current.dirty, applied.dirty) };
      },
      { design: state.design, dirty: state.dirty },
    );

    const removed = new Set(trailing.map((entry) => entry.logPosition));
    return {
      design: rolledBack.design,
      history: state.history.filter((entry) => !removed.has(entry.logPosition)),
      undoable: state.undoable.filter((target) => !removed.has(target.logPosition)),
      redoable: state.redoable.filter((target) => !removed.has(target.logPosition)),
      localRefs: new Map([...state.localRefs].filter(([, at]) => !removed.has(at))),
      coalesceKey: undefined,
      dirty: rolledBack.dirty,
    };
  } catch (error) {
    console.error(`rollbackDenied: could not take back "${nodeId}" —`, error);
    return null;
  }
};

/**
 * The patch that files one persisted entry, making room for local work that
 * outran it — or `null` when there is nothing to do.
 *
 * Local positions are provisional: a dispatch numbers its entry from what this
 * client believes the tip is, and two people editing at once believe the same
 * thing. When somebody else's edit lands at the position mine assumed, mine
 * move up behind it.
 *
 * A rebase of NUMBERS, not of content — the commands themselves commute, which
 * is what the locks are for. It is also what keeps `expectedTip` correct, so
 * the next save is not spuriously stale.
 */
export const confirmedPatch = (
  state: DesignStoreState,
  entry: PersistedCommand,
): Partial<DesignStoreState> | null => {
  // Mine, and `markPersisted` has already filed it. A save that succeeded
  // proves the position I assumed was right, or `expectedTip` would have
  // refused it.
  if (state.localRefs.has(entry.ref)) return null;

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
        // A moved entry keeps its snapshot: that is a fact about the command,
        // not about the number in front of it.
        ...state.history.slice(persistedCount).map(renumber),
      ],
      persistedThrough: entry.logPosition,
      // The stacks point at positions, so they move with them.
      undoable: state.undoable.map(renumber),
      redoable: state.redoable.map(renumber),
      // And so do the refs, or the relay would name somebody else's entry.
      localRefs: new Map(
        [...state.localRefs].map(([ref, at]) => [
          ref,
          at > state.persistedThrough ? at + shift : at,
        ]),
      ),
    };
  } catch (error) {
    console.error(`confirmRemote: "${entry.label}" did not apply —`, error);
    return null;
  }
};
