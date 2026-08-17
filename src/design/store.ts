import { createStore, type StoreApi } from "zustand/vanilla";

import {
  applyCommand,
  applyCommands,
  claimedNodesOf,
  type DirtySet,
  emptyDirty,
  mergeDirty,
  wholeDesignDirty,
} from "./commands";
import { nodeById } from "./lookup";
import { normaliseParamCommand } from "./param-command";
import {
  confirmedPatch,
  persistedPatch,
  rebasedPatch,
  type RebaseOutcome,
  reseededPatch,
  rollbackPatch,
} from "./reconcile";

import type { Design } from "./design";
import type { Command, HistoryEntry } from "./history";
import type { ComponentDef } from "@/registry/component";
import type { WorkloadSpec } from "@/simulation/workload";

/** Declared rather than imported: `design/storage/history.ts` is `server-only`. */
export type PersistedRow = Pick<PersistedCommand, "logPosition" | "createdAt">;

export interface PersistedCommand {
  /** The sender's id for the live relay this confirms. */
  ref: string;
  command: Command;
  label: string;
  logPosition: number;
  createdAt: string;
}

const SNAPSHOT_INTERVAL = 50;

export interface DispatchOptions {
  /**
   * Folds this command into the previous entry when it carries the same key —
   * how a drag stays one undo. Sound only because every arm of `Command` is
   * absolute: the fold keeps the newest command and drops the ones before it.
   */
  coalesceKey?: string;
  /**
   * Applies and records the command, but leaves it off the undo stack.
   *
   * For a mutation nobody would reach for Cmd+Z to reverse. Renaming the
   * document is the case: a person who mistypes a name retypes it, and the
   * cost of the alternative is real -- every rename on the stack sits between
   * someone and the structural edit they actually meant to undo.
   *
   * It stays a `Command` in every other respect, which is the half that
   * matters for invariant 8: it serialises, it relays to a room, it lands in
   * the persisted log with an author beside it, and it replays. What it does
   * not do is claim a slot in an affordance built for edits to the SYSTEM.
   */
  skipUndo?: boolean;
}

export interface ReversalTarget {
  logPosition: number;
  editLabel: string;
}

export interface DesignStoreState {
  /** Where replay starts. Only `load` replaces it. */
  base: Design;
  /** The position `base` is at — `0` unless seeded with a window of a longer log. */
  basePosition: number;
  design: Design;
  workload: WorkloadSpec;
  /** Append-only. Nothing here truncates it, and no position is ever reused. */
  history: HistoryEntry[];
  /** What undo and redo would reverse next, most recent last. */
  undoable: ReversalTarget[];
  redoable: ReversalTarget[];
  /**
   * The highest log position the server is known to hold. Advanced only once a
   * write comes back — a failed save has to leave its entries pending, or they
   * are lost from the record while still being in the document.
   */
  persistedThrough: number;
  /** The last dispatch's key, for folding a gesture into one entry. */
  coalesceKey: string | undefined;
  /** Accumulates across dispatches until the renderer takes it. */
  dirty: DirtySet;

  /** Fixed for the store's lifetime. The gated methods below no-op under it. */
  readOnly: boolean;
  /** `entityId` to the `connectionId` holding it. Empty for a design with no room. */
  locks: Map<string, string>;
  /** This client's own connection, so its own locks read as available. */
  selfConnectionId: string | null;
  setLocks: (locks: Map<string, string>, selfConnectionId: string | null) => void;
  /** Take back this client's unsaved edits to a node the room refused it. */
  rollbackDenied: (nodeId: string) => void;
  /**
   * Set whenever a gated method refuses, for a React-layer listener to render.
   * `occurrence` counts refusals rather than flagging one, so the same refusal
   * twice running is two events a `useEffect` keyed on it fires for; it is not
   * a position in anything.
   *
   * A union rather than one shape with a nullable holder. A read-only refusal
   * has nobody to name, and the holder on the other arm is the connection the
   * lock check just read out of `locks`, so it is never absent — which is a
   * guard the reader used to have to write for itself.
   *
   * What was attempted is not carried. The store logs it, and both listeners
   * report the refusal rather than the edit: one says you cannot edit this
   * design at all, the other names who is holding the node.
   */
  rejection:
    | { reason: "read-only"; occurrence: number }
    | { reason: "held-by-another"; holderConnectionId: string; occurrence: number }
    | null;

  dispatch: (command: Command, label: string, options?: DispatchOptions) => void;
  undo: () => void;
  redo: () => void;
  setWorkload: (workload: WorkloadSpec) => void;
  /** A viewer may not change the workload, but must still see it change. */
  applyRemoteWorkload: (workload: WorkloadSpec) => void;
  /**
   * Record what a save assigned. Monotonic. Takes the rows rather than a tip
   * because `createdAt` is Postgres's, and a peer filing an entry needs the
   * same timestamp a reload would show.
   */
  markPersisted: (rows: readonly PersistedRow[]) => void;
  /**
   * The entries the last save persisted, paired with the refs they were relayed
   * under. A field rather than a callback because `RealtimeProvider` mounts
   * INSIDE `DesignProvider`, so the seam has to subscribe inward.
   */
  lastPersisted: PersistedCommand[];
  /**
   * Replace the document and its log wholesale, keeping camera and selection.
   * The recovery of last resort — unsaved local work does not survive.
   */
  reseed: (design: Design, workload: WorkloadSpec, seed?: DesignSeed) => void;
  /**
   * The same adoption, replaying this client's unsaved edits on top instead of
   * discarding them. Returns what survived and what did not, because the caller
   * has to say so — a rebase that drops an edit silently is the destructive
   * recovery it replaces, only harder to notice.
   */
  rebase: (design: Design, workload: WorkloadSpec, seed?: DesignSeed) => RebaseOutcome;
  /**
   * Somebody else's edit, applied at once and held UNLOGGED under `ref`. It has
   * no `logPosition` until its writer's save lands, and `history` has to stay
   * dense for `designAt` to slice it.
   *
   * So while a preview is outstanding, `designAt(tip)` is missing it, and an
   * undo computes its inverse against a document without somebody's in-flight
   * edit. Safe exactly when the two touch different entities, which is what the
   * locks guarantee.
   */
  applyRemotePreview: (ref: string, command: Command, label: string) => void;
  /**
   * File persisted entries into the log at the positions Postgres gave them,
   * applying any that were never previewed.
   */
  confirmRemote: (entries: readonly PersistedCommand[]) => void;
  /** Replace the document. History does not survive, because it would not apply. */
  load: (design: Design, workload?: WorkloadSpec) => void;
  /** Remote edits applied to `design` but not yet in `history`, oldest first. */
  pendingRemote: { ref: string; command: Command; label: string }[];
  /**
   * Refs this client minted, for entries it has not seen persisted yet. The
   * relay publishes to the whole channel, so your own command comes back to
   * you; this is how it is recognised, and applying it again would double every
   * edit you make.
   */
  localRefs: Map<string, number>;
  /** Read and clear together, so a dispatch between the two cannot be lost. */
  takeDirty: () => DirtySet;
}

export type DesignStore = StoreApi<DesignStoreState>;

export interface DesignStoreOptions {
  /** Injected because `HistoryEntry.createdAt` is a clock, and a clock in a test is a flake. */
  now?: () => string;
  /** Mints the id a command is relayed under. Injected for the reason `now` is. */
  newRef?: () => string;
  /** Defaults `false` — every caller but a viewer-role design page. */
  readOnly?: boolean;
  /**
   * Needed only to resolve a param's default, which is what tells a `setParam`
   * carrying that default apart from one carrying a real value. Absent means no
   * normalisation, so a caller omitting it can write a resolved default into a
   * design — a real degradation against invariant 3 rather than a nicety.
   */
  components?: ReadonlyMap<string, ComponentDef>;
  /**
   * A window of the design's persisted log, and the design it starts from.
   * Absent means a document whose history starts here.
   *
   * `design` is still whatever `createDesignStore` was handed: the `design`
   * column stays authoritative for what the document IS, and the log is the
   * record of how it got there.
   */
  seed?: DesignSeed;
}

export interface DesignSeed {
  /** The design AT `basePosition` — what `designAt` replays forward from. */
  base: Design;
  basePosition: number;
  history: HistoryEntry[];
}

/**
 * The design as it stood after the entry at `logPosition`.
 *
 * `snapshot` holds the design AFTER its own entry's command, so replay starts at
 * the snapshot and applies everything strictly after it. **The persisted log
 * uses the opposite convention** (`design/storage/history.ts`); reading either
 * the wrong way puts every replayed design one command behind.
 *
 * `basePosition` is the floor — anything earlier is outside the window this
 * store holds and comes back as `base` rather than as a wrong answer.
 */
export const designAt = (
  state: Pick<DesignStoreState, "base" | "history" | "basePosition">,
  logPosition: number,
): Design => {
  const applied = state.history.slice(0, Math.max(0, logPosition - state.basePosition));
  // `findLastIndex` is ES2023 and this project's lib is ES2022 — bumping the
  // baseline is a browser-support decision rather than a convenience.
  const snapshotIndex = applied.reduce(
    (latest, entry, index) => (entry.snapshot === undefined ? latest : index),
    -1,
  );
  const start = applied[snapshotIndex]?.snapshot ?? state.base;
  const since = applied.slice(snapshotIndex + 1).map((entry) => entry.command);

  return applyCommands(start, since).design;
};

/**
 * The ref this client relayed the entry at `logPosition` under, or `undefined`
 * for a peer's entry and for one already saved — `persistedPatch` drops a ref
 * once the position it names is durable.
 *
 * A scan rather than a second index kept in step with the first. `localRefs` is
 * keyed by ref because the hot read is the other direction: every frame the
 * relay delivers asks whether it is this client's own echo.
 */
export const localRefAt = (
  state: Pick<DesignStoreState, "localRefs">,
  logPosition: number,
): string | undefined => [...state.localRefs].find(([, at]) => at === logPosition)?.[0];

/**
 * Keeps a workload pointing at a node that exists. Returns the same object when
 * every source still resolves, which is what the autosave subscription tests to
 * decide whether to write.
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

  /** The command to log, or `null` for an edit that turns out to change nothing. */
  const commandToLog = (command: Command, design: Design): Command | null => {
    if (command.op !== "setParam") return command;

    const node = nodeById(design, command.nodeId);
    const component = node ? components?.get(node.component) : undefined;
    const spec = component?.params.find((each) => each.key === command.key);

    return normaliseParamCommand(command, spec, design);
  };

  /** One past the tip of the window, or past `basePosition` when it is empty. */
  const nextPosition = (state: DesignStoreState): number =>
    (state.history.at(-1)?.logPosition ?? state.basePosition) + 1;

  // `zustand/vanilla` rather than `create`, which returns a React hook: a
  // document layer that exports a hook cannot be driven headlessly.
  return createStore<DesignStoreState>()((set, get) => {
    const nextOccurrence = (state: DesignStoreState): number =>
      (state.rejection?.occurrence ?? 0) + 1;

    const rejectReadOnly = (attempted: string) => {
      console.warn(`${attempted}: ignored — this design is read-only`);
      set((state) => ({ rejection: { reason: "read-only", occurrence: nextOccurrence(state) } }));
    };

    const rejectHeld = (attempted: string, holderConnectionId: string) => {
      console.warn(`${attempted}: ignored — that node is held by another editor`);
      set((state) => ({
        rejection: {
          reason: "held-by-another",
          holderConnectionId,
          occurrence: nextOccurrence(state),
        },
      }));
    };

    /**
     * Undo and redo, which are one operation in two directions: take the entry
     * on top of a stack, append its inverse to the log, and move it to the
     * other stack.
     *
     * Uniform because a redo reverses the UNDO entry rather than re-applying
     * the original command, which keeps `undoesLogPosition` a chain rather than
     * a set — and means undo after a redo needs no special case.
     */
    const reverseTopOf = (direction: "undo" | "redo") => {
      const state = get();
      if (state.readOnly) {
        rejectReadOnly(direction === "undo" ? "undo the last edit" : "redo the last edit");
        return;
      }

      const isUndo = direction === "undo";
      const taken = isUndo ? state.undoable : state.redoable;
      const target = taken.at(-1);
      if (!target) return;

      // Positions run consecutively from `basePosition + 1`, so an index is a
      // position minus the window's offset. The guard is what
      // `noUncheckedIndexedAccess` asks for, not a case that arises.
      const entry = state.history[target.logPosition - state.basePosition - 1];
      if (!entry) return;

      // An inverse is computed from the state its command was applied to, so
      // this replays to the position before the entry. Deliberately not
      // remembered at dispatch time instead: a stack holding commands is the
      // ad-hoc inverse stack invariant 8 warns about.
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
        // A reversal is relayed like any other edit, which takes a ref. Never
        // folded, so this is always a fresh one.
        localRefs: new Map(state.localRefs).set(newRef(), logPosition),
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
      // A seeded window came FROM the server, so its tip is already durable.
      persistedThrough: seed?.history.at(-1)?.logPosition ?? seed?.basePosition ?? 0,
      pendingRemote: [],
      localRefs: new Map(),
      lastPersisted: [],
      undoable: [],
      redoable: [],
      coalesceKey: undefined,
      dirty: emptyDirty(),
      readOnly,
      locks: new Map(),
      selfConnectionId: null,
      rejection: null,

      dispatch: (command, label, options = {}) => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly(label);
          return;
        }

        /*
         * Enforcement only — the claim itself happens on selection
         * (`docs/MILESTONE-17.md`, step 5), so almost nothing reaches here.
         * What is left is the paths that mutate a node without selecting it — a
         * replica stepper under the pointer, a rule's fix reaching a node
         * elsewhere — and the round trip between selecting and being told no.
         */
        const heldBy = claimedNodesOf(command)
          .map((nodeId) => state.locks.get(nodeId))
          .find((holder) => holder !== undefined && holder !== state.selfConnectionId);
        if (heldBy !== undefined) {
          rejectHeld(label, heldBy);
          return;
        }

        // Invariant 3, enforced at the one point every command passes through.
        const logged = commandToLog(command, state.design);
        if (logged === null) return;

        try {
          const result = applyCommand(state.design, logged);

          // A drag is one edit, not forty.
          const isSameGestureAsLast =
            options.coalesceKey !== undefined && options.coalesceKey === state.coalesceKey;
          const foldedEntry = isSameGestureAsLast ? state.history.at(-1) : undefined;

          const kept = foldedEntry ? state.history.slice(0, -1) : state.history;
          const logPosition = foldedEntry?.logPosition ?? nextPosition(state);

          /*
           * One ref per LOG ENTRY, so a coalescing drag keeps the one it
           * started with — which is what lets the relay's throttle collapse
           * forty frames of a drag into one edit on everybody else's board. A
           * ref per dispatch would relay forty commands for an edit that is one.
           */
          const existingRef = foldedEntry ? localRefAt(state, logPosition) : undefined;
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
            //
            // `skipUndo` leaves the stack exactly as it was, which keeps the
            // edit BELOW a rename reachable by one Cmd+Z rather than two.
            undoable: options.skipUndo
              ? state.undoable
              : [
                  ...(foldedEntry ? state.undoable.slice(0, -1) : state.undoable),
                  { logPosition, editLabel: label },
                ],
            // Editing after an undo discards what was undone from the redo
            // stack, never from the log — nothing a co-editor did is deleted.
            // A `skipUndo` command is not that kind of editing: it never
            // entered the stack, so it has no business emptying the other one.
            redoable: options.skipUndo ? state.redoable : [],
            coalesceKey: options.coalesceKey,
            localRefs:
              existingRef === undefined
                ? new Map(state.localRefs).set(ref, logPosition)
                : state.localRefs,
            dirty: mergeDirty(state.dirty, result.dirty),
          });
        } catch (error) {
          // A command that does not hold against the current design — a stale
          // reference from a race, or a bug, never a reachable domain outcome.
          // The throw happens before `set` above, so the document is exactly as
          // it was and there is nothing to roll back.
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

      applyRemoteWorkload: (workload) => {
        set({ workload });
      },

      setLocks: (locks, selfConnectionId) => {
        set({ locks, selfConnectionId });
      },

      rollbackDenied: (nodeId) => {
        const patch = rollbackPatch(get(), nodeId);
        if (patch !== null) set(patch);
      },

      markPersisted: (rows) => {
        const patch = persistedPatch(get(), rows);
        if (patch !== null) set(patch);
      },

      reseed: (design, workload, seed) => {
        set(reseededPatch(get(), design, workload, seed));
      },

      rebase: (design, workload, seed) => {
        const outcome = rebasedPatch(get(), design, workload, seed);
        set(outcome.patch);
        return outcome;
      },

      applyRemotePreview: (ref, command, label) => {
        const state = get();
        // Your own edit, come back around: it is already in `history` from the
        // dispatch that sent it.
        if (state.localRefs.has(ref)) return;
        // Already previewed, and replaying a command twice is not idempotent.
        if (state.pendingRemote.some((each) => each.ref === ref)) return;

        try {
          const result = applyCommand(state.design, command);

          set({
            design: result.design,
            pendingRemote: [...state.pendingRemote, { ref, command, label }],
            dirty: mergeDirty(state.dirty, result.dirty),
          });
        } catch (error) {
          // The two documents have diverged, which retrying cannot fix.
          console.error(`applyRemotePreview: "${label}" did not apply —`, error);
        }
      },

      confirmRemote: (entries) => {
        for (const entry of entries) confirmOne(entry);
      },

      load: (design, workload) => {
        // A dangling source injects no traffic at all, which reads as a broken
        // solver rather than a broken reference — so re-point rather than
        // refuse, whether the workload came WITH the design or was already here.
        const incoming = workload ?? get().workload;

        set({
          workload: repointedWorkload(incoming, design),
          base: design,
          // A different document, so its log is a different log.
          basePosition: 0,
          design,
          history: [],
          persistedThrough: 0,
          undoable: [],
          redoable: [],
          pendingRemote: [],
          localRefs: new Map(),
          lastPersisted: [],
          coalesceKey: undefined,
          // Everything on screen is stale, including whatever the outgoing
          // design had drawn.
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
 * The entries a save still has to send, oldest first. Derived rather than kept
 * as a second array, which could drift from the log — and "which of these has
 * the server got" is exactly the question a stale copy would answer wrongly.
 */
export const pendingHistory = (state: DesignStoreState): HistoryEntry[] =>
  state.history.filter((entry) => entry.logPosition > state.persistedThrough);

/**
 * Local edits the room may be told about now, with the refs to tell it under.
 * Safe to call on every change: the relay drops a ref whose payload has not
 * moved, so re-offering the same list costs nothing.
 *
 * `unansweredClaims` is a required argument rather than an optional one because
 * there is no correct use of the unfiltered list. A claim is answered a round
 * trip after selecting, and the throttle's leading edge puts a drag's first
 * frame on the socket immediately — so relaying inside that window, for an edit
 * `rollbackDenied` may take back, leaves every other board with a move no save
 * will confirm. Held here instead, and offered again once the claim is answered.
 */
export const pendingRelay = (
  state: DesignStoreState,
  unansweredClaims: ReadonlySet<string>,
): { ref: string; command: Command; label: string }[] =>
  pendingHistory(state).flatMap((entry) => {
    const ref = localRefAt(state, entry.logPosition);
    if (ref === undefined) return [];
    if (claimedNodesOf(entry.command).some((nodeId) => unansweredClaims.has(nodeId))) return [];
    return [{ ref, command: entry.command, label: entry.label }];
  });
