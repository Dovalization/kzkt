import { applyCommand, claimedNodesOf, mergeDirty, wholeDesignDirty } from "@/design/commands";

import { designAt, pendingHistory } from "./store";

import type { DesignSeed, DesignStoreState, PersistedCommand, PersistedRow } from "./store";
import type { Design } from "@/design/design";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * Reconciling what this client believes with what the server said.
 *
 * Four functions, near enough one shape: take the state and one thing that
 * arrived, return the patch it implies, or `null` for nothing to do. Pure, so
 * the subtlest logic in the document — renumbering local work around somebody
 * else's edit, and taking back an edit the room refused — can be read and
 * tested without a store. `reseededPatch` is the odd one and never returns
 * `null`: it replaces rather than reconciles, and its caller has already
 * decided the server is ahead.
 *
 * Split out of `store.ts` when that file reached its size budget. The type-only
 * import back from `store.ts` is a cycle TypeScript erases; the two VALUE
 * imports are pure selectors that live there because every other reader of them
 * does.
 */

/**
 * The patch a save's returned rows produce: what is durable, and what to relay.
 *
 * Pure and module-level for the same reason `confirmedPatch` and
 * `rollbackPatch` are — the pairing of a position to the ref its command went
 * out under is worth reading on its own, and the factory has a size budget.
 */
export const persistedPatch = (
  state: DesignStoreState,
  rows: readonly PersistedRow[],
): Partial<DesignStoreState> | null => {
  if (rows.length === 0) return null;

  // Pair each row with the ref its command was relayed under, so peers can
  // match the position to the edit they already applied.
  const lastPersisted = rows.flatMap<PersistedCommand>((row) => {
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
  return {
    persistedThrough: Math.max(state.persistedThrough, highest),
    lastPersisted,
    // Their job is done: a ref only exists to tie a relay to the position that
    // follows it, and holding them would grow without bound.
    ownRefs: new Map([...state.ownRefs].filter(([, at]) => at > highest)),
  };
};

/**
 * The patch that adopts a document from the server wholesale.
 *
 * The recovery of last resort — a resume gap wider than the replay buffer, or a
 * save refused as stale. Everything provisional goes, because the stacks point
 * at positions this log does not have and the previews were never ours.
 *
 * Never `null`: unlike the three below it this is not reconciliation but
 * replacement, and the caller has already decided the server is ahead.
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
    ownRefs: new Map(),
    lastPersisted: [],
    coalesceKey: undefined,
    dirty: mergeDirty(wholeDesignDirty(state.design), wholeDesignDirty(design)),
  };
};

/**
 * The patch that takes back this client's unsaved edits to one node, or `null`
 * when there is nothing safe to take back.
 *
 * Pure and module-level so the reversal can be read without a store, and so
 * `createDesignStore` stays inside its size budget.
 */
export const rollbackPatch = (
  state: DesignStoreState,
  nodeId: string,
): Partial<DesignStoreState> | null => {
  /*
   * The trailing run of my unsaved edits claiming this node.
   *
   * Trailing because removing from the middle would leave a hole in a log
   * that has to stay dense for `designAt` to slice it. In practice the
   * denial lands within a Redis round trip of the first mutation, so this
   * is one entry — usually the coalesced whole of a drag.
   */
  const unsaved = pendingHistory(state);
  const keep = unsaved.filter((entry) => !claimedNodesOf(entry.command).includes(nodeId));
  const trailing = unsaved.slice(keep.length);
  if (
    trailing.length === 0 ||
    trailing.some((entry) => !claimedNodesOf(entry.command).includes(nodeId))
  ) {
    // Somebody else's edit is interleaved with mine, so taking mine out
    // would renumber theirs. Left standing and said out loud rather than
    // half-done: the save will be refused and the reload will settle it.
    if (trailing.length > 0) {
      console.warn(`rollbackDenied: "${nodeId}" is not the tail of this client's edits`);
    }
    return null;
  }

  try {
    // Newest first, each inverse computed against the document as it stood
    // before its own command.
    const design = [...trailing].reverse().reduce((current, entry) => {
      const before = designAt(state, entry.logPosition - 1);
      return applyCommand(current, applyCommand(before, entry.command).inverse).design;
    }, state.design);

    const removed = new Set(trailing.map((entry) => entry.logPosition));
    return {
      design,
      history: state.history.filter((entry) => !removed.has(entry.logPosition)),
      undoable: state.undoable.filter((target) => !removed.has(target.logPosition)),
      redoable: state.redoable.filter((target) => !removed.has(target.logPosition)),
      ownRefs: new Map([...state.ownRefs].filter(([, at]) => !removed.has(at))),
      coalesceKey: undefined,
      dirty: mergeDirty(state.dirty, wholeDesignDirty(state.design)),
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
export const confirmedPatch = (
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
