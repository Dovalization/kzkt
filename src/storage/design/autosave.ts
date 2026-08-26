import { pendingHistory } from "kzkt/design/store";

import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { DesignStore, DesignStoreState, PersistedRow } from "kzkt/design/store";
import type { WorkloadInput } from "kzkt/simulation/workload";

export interface AutosaveOptions {
  debounceMs?: number;
  /**
   * The shortest gap between two flushes, whatever the debounce says.
   *
   * A debounce alone is beaten by a rhythm: type, pause, type, pause. Against
   * Postgres that is harmless and this stays 0. Against a Git provider it is
   * the difference between fitting inside a rate limit and not — see
   * `docs/MILESTONE-31.md` for the arithmetic, which is per REQUEST rather than
   * per commit.
   */
  floorMs?: number;
  /**
   * Skip a flush that has nothing unpersisted behind it.
   *
   * **The name used to be `onlySaveLocalEdits` and described a peer**, back
   * when a second person's previewed command could move this store. Phase 20
   * deleted all of that; the guard survived because it is still right, for a
   * reason nobody had written down.
   *
   * What it actually prevents: `history` moves without producing work to write
   * in two ordinary cases — a rebase adopting the server's document, and
   * `markPersisted` clearing the log after a save landed. Both would otherwise
   * schedule a write of something already durable.
   *
   * Off by default because a sink with no log has nothing pending EVER, so the
   * same rule would stop it saving at all. A scenario attempt is that sink.
   */
  onlyWhenLogPending?: boolean;
}

const DEBOUNCE_MS = 500;

/** Everything one flush is responsible for. */
export interface AutosaveDocument {
  design: Design;
  workload: WorkloadInput;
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
  const floorMs = options.floorMs ?? 0;
  const onlyWhenLogPending = options.onlyWhenLogPending ?? false;

  const pending: {
    timer: ReturnType<typeof setTimeout> | null;
    document: AutosaveDocument | null;
    /**
     * When the last flush STARTED, not when it landed.
     *
     * The floor is about how often this side issues a write, and a slow save
     * must not earn the next one an earlier slot than a fast one did.
     */
    lastFlushAt: number;
  } = {
    timer: null,
    document: null,
    // `-Infinity` rather than 0 so the very first flush is never held back by a
    // floor measured against an epoch nobody was editing in.
    lastFlushAt: Number.NEGATIVE_INFINITY,
  };

  const flush = () => {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = null;

    const document = pending.document;
    pending.document = null;
    if (!document) return;

    pending.lastFlushAt = Date.now();

    // The rows the save assigned, not a tip this side computed: `createdAt` is
    // Postgres's. `null` is a refusal, and leaves everything pending.
    void save(document).then((persisted) => {
      if (persisted !== null) store.getState().markPersisted(persisted);
    });
  };

  /** Hold this state for the next flush, restarting the debounce. */
  const schedule = (state: DesignStoreState) => {
    pending.document = {
      design: state.design,
      workload: state.workload,
      history: pendingHistory(state),
      expectedTip: state.persistedThrough,
    };
    if (pending.timer !== null) clearTimeout(pending.timer);

    // Whichever is later: the debounce from now, or the floor from the last
    // flush. `Math.max` rather than a branch, because a floor of 0 then
    // collapses to the debounce with nothing to read past.
    const sinceLast = Date.now() - pending.lastFlushAt;
    pending.timer = setTimeout(flush, Math.max(debounceMs, floorMs - sinceLast));
  };

  const unsubscribe = store.subscribe((state, previous) => {
    const hasDesignChanged = state.design !== previous.design;
    const hasWorkloadChanged = state.workload !== previous.workload;
    if (!hasDesignChanged && !hasWorkloadChanged) return;

    const pendingLocal = pendingHistory(state);

    /*
     * Whether anything moved that is worth writing. The LOG is the test, not
     * the design — `history` moves for reasons that produce no work: a rebase
     * adopts the server's entries, and `markPersisted` clears the ones a save
     * just landed. Both change `history` and leave nothing pending.
     *
     * Both halves are needed. The identity check alone would fire on a
     * `markPersisted` that changed nothing else; the pending check alone would
     * fire on every unrelated state change while work happened to be pending.
     */
    const hasWorkToWrite = state.history !== previous.history && pendingLocal.length > 0;
    if (onlyWhenLogPending && !hasWorkToWrite && !hasWorkloadChanged) return;

    schedule(state);
  });

  /*
   * Work that was already pending when this subscribed.
   *
   * A subscription only sees what happens NEXT, and there is one moment where
   * that is not enough. A save refused as stale calls `router.refresh()`, the
   * fresh `scene` object re-runs every effect that depends on it, and React
   * runs ALL cleanups before ANY effect -- so the autosave teardown happens
   * first, the rebase applies its replayed commands second, with nothing
   * listening, and this resubscribes third having missed the change.
   *
   * The work was never lost: it sat pending until the next edit produced a
   * change the live subscription could see. But a tab that recovers from a
   * conflict and then goes idle holds that work client-side indefinitely, which
   * is the one state autosave exists to prevent.
   *
   * Asking once at subscribe time closes it, and covers the same shape wherever
   * else it appears -- a store seeded with entries the server does not have yet
   * would have waited on an edit too.
   */
  const initial = store.getState();
  if (pendingHistory(initial).length > 0) schedule(initial);

  /*
   * A tab going away is the moment the pending write is most likely to be the
   * only copy, and at a thirty-second cadence it is up to thirty seconds of
   * somebody's work rather than half a second.
   *
   * `visibilitychange` rather than `beforeunload`: a mobile browser may never
   * fire `beforeunload` at all, and `hidden` is the last event guaranteed
   * before a tab is discarded. Guarded because this module is exercised in a
   * Node test environment where there is no document.
   */
  const flushOnHide = () => {
    if (globalThis.document?.visibilityState === "hidden") flush();
  };
  globalThis.document?.addEventListener("visibilitychange", flushOnHide);

  return () => {
    globalThis.document?.removeEventListener("visibilitychange", flushOnHide);
    flush();
    unsubscribe();
  };
}
