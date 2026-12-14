import { applyCommand, applyCommands } from "kzkt/design/commands";
import {
  buildEmptyDirtySet,
  buildWholeDesignDirtySet,
  type DirtySet,
  mergeDirty,
} from "kzkt/design/dirty-set";
import { getNode } from "kzkt/design/lookup";
import { normaliseParamCommand } from "kzkt/design/param-command";
import {
  planRequestClassChange,
  type RequestClassChange,
  toRequestClassChange,
} from "kzkt/design/request-class-commands";
import { createStore, type StoreApi } from "zustand/vanilla";

import {
  persistedPatch,
  rebasedPatch,
  type RebaseOutcome,
  replayedPatch,
  reseededPatch,
} from "./reconcile";

import type { Design } from "kzkt/design/design";
import type { Command, HistoryEntry, LabelledCommand } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { RequestClass, WorkloadInput } from "kzkt/simulation/workload";

/**
 * The shape a persisted log answered with, kept as a type after the log went.
 *
 * Declared here rather than imported because the module that produced it was
 * `server-only`; Phase 35 deleted that module along with `design_history`, and
 * `markPersisted` is now what a store does with rows nothing sends it. Kept
 * because the store's own replay convention is written against it — see
 * `designAt` below.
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
  /**
   * The request classes before and after this edit, for a change of the class set. Undo puts the
   * classes back beside the edges' re-key, so the two are one step (ADR-050). The workload stays
   * out of the design and its log: only the undo step carries it.
   */
  requestClasses?: RequestClassStep;
}

export interface RequestClassStep {
  before: RequestClass[];
  after: RequestClass[];
}

export interface ReversalTarget {
  logPosition: number;
  editLabel: string;
  /** Present when the step changed the class set. Reversing it restores `before`. */
  requestClasses?: RequestClassStep;
}

export interface DesignStoreState {
  /** Where replay starts. Only `load` replaces it. */
  base: Design;
  /** The position `base` is at — `0` unless seeded with a window of a longer log. */
  basePosition: number;
  design: Design;
  workload: WorkloadInput;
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
  /**
   * Set whenever a gated method refuses, for a React-layer listener to render.
   * `occurrence` counts refusals rather than flagging one, so the same refusal
   * twice running is two events a `useEffect` keyed on it fires for; it is not
   * a position in anything.
   *
   * No reason, because there is one: the design is read-only. It carried a
   * discriminant while a node somebody else was holding was the other answer,
   * and a discriminant with one value is a check no reader can fail.
   *
   * What was attempted is not carried. The store logs it, and the listener
   * reports the refusal rather than the edit — a user needs to know that
   * editing is unavailable, not that "scaled to 2" was the thing refused.
   */
  rejection: { occurrence: number } | null;
  /**
   * What holds the design while its home changes, such as a rename, or `null`.
   *
   * Edits still land under it. It stops a second move of home from starting, and it tells the
   * controls that write to the repository that nothing is bound to write through.
   */
  hold: string | null;
  /** `false`, and nothing changes, when the design is held already. */
  takeHold: (holder: string) => boolean;
  clearHold: () => void;

  dispatch: (command: Command, label: string, options?: DispatchOptions) => void;
  undo: () => void;
  redo: () => void;
  /**
   * Also dispatches one undoable batch when the classes change: each new class takes the first
   * old class's settings on every edge, and each removed class leaves every edge (A70). Undo takes
   * the classes back with the edges (ADR-050). The rate and the mix of the classes are not undone.
   */
  setWorkload: (workload: WorkloadInput) => void;
  /**
   * Record what a save assigned. Monotonic. Takes the rows rather than a tip
   * because `createdAt` is Postgres's, and a peer filing an entry needs the
   * same timestamp a reload would show.
   */
  markPersisted: (rows: readonly PersistedRow[]) => void;
  /**
   * Replace the document and its log wholesale, keeping camera and selection.
   * The recovery of last resort — unsaved local work does not survive.
   */
  reseed: (design: Design, workload: WorkloadInput, seed?: DesignSeed) => void;
  /**
   * The same adoption, replaying this client's unsaved edits on top instead of
   * discarding them. Returns what survived and what did not, because the caller
   * has to say so — a rebase that drops an edit silently is the destructive
   * recovery it replaces, only harder to notice.
   */
  rebase: (design: Design, workload: WorkloadInput, seed?: DesignSeed) => RebaseOutcome;
  /**
   * The same adoption again, replaying edits the CALLER derived rather than the
   * ones this session is holding.
   *
   * **Which is what stops a conflict's third answer depending on the tab.**
   * `rebase` replays `pendingHistory`, a reload empties it, and arriving at a
   * conflict almost always means a reload — so replaying nothing onto theirs is
   * take-theirs under another name. `toChangeset` derives the edits from a
   * merge base instead, and a base comes out of the repository rather than out
   * of memory. Phase 39
   */
  replay: (
    design: Design,
    workload: WorkloadInput,
    edits: readonly LabelledCommand[],
    seed?: DesignSeed,
  ) => RebaseOutcome;
  /** Replace the document. History does not survive, because it would not apply. */
  load: (design: Design, workload?: WorkloadInput) => void;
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
   * Needed only to resolve a param's default, which is what tells a `setParam`
   * carrying that default apart from one carrying a real value. Absent means no
   * normalisation, so a caller omitting it can write a resolved default into a
   * design — a real degradation against invariant 3 rather than a nicety.
   */
  components?: ReadonlyMap<string, ComponentDefinition>;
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
 * used the opposite convention**, and reading either the wrong way put every
 * replayed design one command behind. That log was `design_history` and went
 * with Phase 35; the warning stays because the convention here is the one a
 * future reader has to get right, and it is the unusual one.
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
 * Keeps a workload pointing at a node that exists. Returns the same object when
 * every source still resolves, which is what the autosave subscription tests to
 * decide whether to write.
 */
const repointedWorkload = (workload: WorkloadInput, design: Design): WorkloadInput => {
  const known = new Set(design.nodes.map((node) => node.id));
  if (workload.requestClasses.every((each) => known.has(each.entryNodeId))) return workload;

  const fallback = design.nodes[0]?.id;
  if (!fallback) return workload;

  return {
    ...workload,
    requestClasses: workload.requestClasses.map((each) =>
      known.has(each.entryNodeId) ? each : { ...each, entryNodeId: fallback },
    ),
  };
};

export function createDesignStore(
  initial: Design,
  initialWorkload: WorkloadInput,
  options: DesignStoreOptions = {},
): DesignStore {
  const now = options.now ?? (() => new Date().toISOString());
  const readOnly = options.readOnly ?? false;
  const { components, seed } = options;

  /** The command to log, or `null` for an edit that turns out to change nothing. */
  const commandToLog = (command: Command, design: Design): Command | null => {
    if (command.op !== "setParam") return command;

    const node = getNode(design, command.nodeId);
    const component = node ? components?.get(node.componentId) : undefined;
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
      set((state) => ({ rejection: { occurrence: nextOccurrence(state) } }));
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
    const reverseTop = (direction: "undo" | "redo") => {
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
      const classStep = target.requestClasses;
      const grown: ReversalTarget[] = [
        ...(isUndo ? state.redoable : state.undoable),
        {
          logPosition,
          editLabel: target.editLabel,
          ...(classStep && {
            requestClasses: { before: classStep.after, after: classStep.before },
          }),
        },
      ];

      set({
        ...(classStep && {
          workload: {
            ...state.workload,
            requestClasses: buildRestoredClassSet(state.workload.requestClasses, classStep.before),
          },
        }),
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

    return {
      base: seed?.base ?? initial,
      basePosition: seed?.basePosition ?? 0,
      design: initial,
      workload: initialWorkload,
      history: seed?.history ?? [],
      // A seeded window came FROM the server, so its tip is already durable.
      persistedThrough: seed?.history.at(-1)?.logPosition ?? seed?.basePosition ?? 0,
      undoable: [],
      redoable: [],
      coalesceKey: undefined,
      dirty: buildEmptyDirtySet(),
      readOnly,
      locks: new Map(),
      selfConnectionId: null,
      rejection: null,
      hold: null,

      takeHold: (holder) => {
        if (get().hold !== null) return false;
        set({ hold: holder });
        return true;
      },

      clearHold: () => {
        set({ hold: null });
      },

      dispatch: (command, label, options = {}) => {
        const state = get();
        if (state.readOnly) {
          rejectReadOnly(label);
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
                  {
                    logPosition,
                    editLabel: label,
                    ...(options.requestClasses && { requestClasses: options.requestClasses }),
                  },
                ],
            // Editing after an undo discards what was undone from the redo
            // stack, never from the log — nothing a co-editor did is deleted.
            // A `skipUndo` command is not that kind of editing: it never
            // entered the stack, so it has no business emptying the other one.
            redoable: options.skipUndo ? state.redoable : [],
            coalesceKey: options.coalesceKey,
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
        reverseTop("undo");
      },

      redo: () => {
        reverseTop("redo");
      },

      setWorkload: (workload) => {
        if (get().readOnly) {
          rejectReadOnly("change the traffic model");
          return;
        }
        const before = get().workload.requestClasses;
        set({ workload });

        const change = toRequestClassChange(
          before.map((requestClass) => requestClass.id),
          workload.requestClasses.map((requestClass) => requestClass.id),
        );
        const isClassSetChanged = change.added.length > 0 || change.removed.length > 0;
        if (!isClassSetChanged) return;
        // Recorded with no edge to re-key too, so that undo still takes the class back out.
        const commands = planRequestClassChange(get().design, change);
        const requestClasses = [...before, ...workload.requestClasses];
        const label =
          commands.length > 0
            ? toRequestClassLabel(change, requestClasses)
            : toClassSetLabel(change, requestClasses);
        get().dispatch({ op: "batch", label, commands }, label, {
          requestClasses: { before, after: workload.requestClasses },
        });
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

      replay: (design, workload, edits, seed) => {
        /*
         * The one place a derived edit gets a clock and a position. Both are
         * placeholders — `replayedPatch` renumbers from the tip it is seeding
         * to — but `createdAt` is real, and it is `now` rather than a stamp
         * copied from somewhere: these edits were never dispatched, so the
         * moment they happened IS this one.
         */
        const entries = edits.map((edit, index) => ({
          logPosition: index + 1,
          createdAt: now(),
          command: edit.command,
          label: edit.label,
        }));

        const outcome = replayedPatch(get(), design, workload, entries, seed);
        set(outcome.patch);
        return outcome;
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
          coalesceKey: undefined,
          // Everything on screen is stale, including whatever the outgoing
          // design had drawn.
          dirty: mergeDirty(
            buildWholeDesignDirtySet(get().design),
            buildWholeDesignDirtySet(design),
          ),
        });
      },

      takeDirty: () => {
        const { dirty } = get();
        set({ dirty: buildEmptyDirtySet() });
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
 * The classes `wanted` names, in its order. A class still in the workload keeps its current
 * figures, so undoing a split does not also undo a later change to a mix or a label.
 */
const buildRestoredClassSet = (
  current: readonly RequestClass[],
  wanted: readonly RequestClass[],
): RequestClass[] =>
  wanted.map((requestClass) => current.find((each) => each.id === requestClass.id) ?? requestClass);

const toClassSetLabel = (
  change: RequestClassChange,
  requestClasses: readonly RequestClass[],
): string => {
  const getClassLabel = (id: string) =>
    requestClasses.find((requestClass) => requestClass.id === id)?.label ?? id;
  const added = change.added.map(getClassLabel).join(" and ");
  const removed = change.removed.map(getClassLabel).join(" and ");
  const parts = [
    added === "" ? "" : `added ${added} to`,
    removed === "" ? "" : `removed ${removed} from`,
  ];
  return `${parts.filter(Boolean).join(", and ")} the request classes`;
};

const toRequestClassLabel = (
  change: RequestClassChange,
  requestClasses: readonly RequestClass[],
): string => {
  const getClassLabel = (id: string) =>
    requestClasses.find((requestClass) => requestClass.id === id)?.label ?? id;
  const added = change.added.map(getClassLabel).join(" and ");
  if (change.copiedFrom !== undefined && added !== "") {
    return `copied the edge settings of ${getClassLabel(change.copiedFrom)} to ${added}`;
  }
  return `removed ${change.removed.map(getClassLabel).join(" and ")} from the edges`;
};
