import { pendingHistory } from "@/design/store";

import type { Design } from "@/design/design";
import type { HistoryEntry } from "@/design/history";
import type { DesignStore, PersistedRow } from "@/design/store";
import type { WorkloadSpec } from "@/simulation/workload";

export interface AutosaveOptions {
  debounceMs?: number;
  /**
   * Hold back a flush whose change came from a peer rather than from here. Only
   * a sink that keeps a command log can tell the two apart, which is why this
   * is off by default: one with no log has nothing pending EVER, and the same
   * rule would stop it saving at all.
   *
   * A peer's edit reaches the row through THEIR save, in the same transaction
   * that appends its log entry. Writing it here too would put a command in the
   * `design` column with no entry behind it.
   */
  onlySaveLocalEdits?: boolean;
}

const DEBOUNCE_MS = 500;

/** Everything one flush is responsible for. */
export interface AutosaveDocument {
  design: Design;
  workload: WorkloadSpec;
  /**
   * History entries the server does not have yet, oldest first — empty for a
   * sink that keeps no log, which is every caller but a named design.
   */
  history: HistoryEntry[];
  /**
   * The log tip these entries were computed against, so the server can refuse
   * a save whose log moved underneath it rather than interleaving commands
   * that no longer compose (`docs/MILESTONE-16.md`).
   */
  expectedTip: number;
}

/**
 * Persist the store's document via a caller-supplied save function, debounced,
 * and return a function that stops. Subscribed to the store directly rather
 * than through a component, so a background write is not coupled to a render.
 *
 * Stopping FLUSHES rather than cancelling: the pending write is the last
 * `debounceMs` of someone's work, and a teardown is when it is most likely to
 * be the only copy.
 *
 * Failures are swallowed — a background autosave has nowhere to report that
 * would not interrupt the person still editing, and `save` itself is free to
 * warn. Entries are marked persisted only once `save` reports it landed, never
 * optimistically, so a failed write leaves them pending for the next flush.
 */
export function startAutosave(
  store: DesignStore,
  save: (document: AutosaveDocument) => Promise<PersistedRow[] | null>,
  options: AutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;
  const onlySaveLocalEdits = options.onlySaveLocalEdits ?? false;

  // The one piece of mutable state here, isolated behind a const-owned object.
  const pending: {
    timer: ReturnType<typeof setTimeout> | null;
    document: AutosaveDocument | null;
  } = {
    timer: null,
    document: null,
  };

  const flush = () => {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = null;

    const document = pending.document;
    pending.document = null;
    if (!document) return;

    // The rows the save assigned, not a tip this side computed: `createdAt` is
    // Postgres's. `null` is a refusal, and leaves everything pending.
    void save(document).then((persisted) => {
      if (persisted !== null) store.getState().markPersisted(persisted);
    });
  };

  const unsubscribe = store.subscribe((state, previous) => {
    const hasDesignChanged = state.design !== previous.design;
    const hasWorkloadChanged = state.workload !== previous.workload;
    if (!hasDesignChanged && !hasWorkloadChanged) return;

    const pendingLocal = pendingHistory(state);

    /*
     * Whose edit moved the document. The LOG is the test, not the design: this
     * client's own work always moves `history`, and a peer's previewed command
     * waits in `pendingRemote` instead.
     *
     * Both halves are needed. Without the identity check a peer typing steadily
     * resets this debounce and holds our own unsaved work back; without the
     * pending check, a `confirmRemote` for an entry this client never previewed
     * moves both, and brings the redundant write straight back.
     */
    const hasLocalEditToWrite = state.history !== previous.history && pendingLocal.length > 0;
    if (onlySaveLocalEdits && !hasLocalEditToWrite && !hasWorkloadChanged) return;

    pending.document = {
      design: state.design,
      workload: state.workload,
      history: pendingLocal,
      expectedTip: state.persistedThrough,
    };
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = setTimeout(flush, debounceMs);
  });

  return () => {
    flush();
    unsubscribe();
  };
}
