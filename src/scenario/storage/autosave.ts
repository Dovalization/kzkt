import { markWritePending } from "@/shared/infra/unload-warning";

import type { DesignStore, DesignStoreState } from "@/design/store";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * When an attempt is written, as opposed to where.
 *
 * `attempt.ts` is the where. This is the cadence, kept separate for the reason
 * the pair was separate when the sink was Postgres: how often to write is a
 * different question from what a write does, and the module that knows one
 * should not have to be edited to change the other.
 *
 * **It is much smaller than the autosave it descends from**, because most of
 * that existed for a sink that is gone. `startAutosave` used to carry the
 * store's pending log and the tip it followed, mark entries persisted once a
 * save reported it landed, hold a floor between two writes so a Git provider's
 * rate limit was respected, and flush work that was already pending when it
 * subscribed — all of it about a named design in Postgres, and all of it
 * deleted with Phase 35. A scenario attempt keeps no log, so the sink that is
 * left needs none of it. Phase 35
 *
 * **The debounce survives even though a local write costs nothing.** It is also
 * what coalesces a drag into one write, and a write per pointer frame would be
 * a write per pointer frame wherever it lands.
 */

/** Everything one flush is responsible for. */
export interface AutosaveDocument {
  design: Design;
  workload: WorkloadInput;
}

/** How long a burst of edits is allowed to settle before one write goes out. */
export interface AutosaveOptions {
  debounceMs?: number;
}

const DEBOUNCE_MS = 500;

/**
 * Persist the store's document via a caller-supplied save function, debounced,
 * and return a function that stops. Subscribed to the store directly rather
 * than through a component, so a background write is not coupled to a render.
 *
 * The save arrives as an argument so this module never imports `attempt.ts` —
 * the cadence has no opinion about the disk, and a test can hand it a spy
 * instead of an IndexedDB.
 *
 * Stopping FLUSHES rather than cancelling: the pending write is the last
 * `debounceMs` of somebody's work, and a teardown is when it is most likely to
 * be the only copy.
 *
 * Failures are swallowed — a background write has nowhere to report that would
 * not interrupt the person still editing, and `save` itself is free to warn.
 */
export function startAutosave(
  store: DesignStore,
  save: (document: AutosaveDocument) => Promise<void>,
  options: AutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  const pending: {
    timer: ReturnType<typeof setTimeout> | null;
    document: AutosaveDocument | null;
    /** From the first edit of a burst until its write lands. */
    markWriteLanded: (() => void) | null;
  } = { timer: null, document: null, markWriteLanded: null };

  const flush = () => {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = null;

    const document = pending.document;
    const markWriteLanded = pending.markWriteLanded;
    pending.document = null;
    pending.markWriteLanded = null;
    if (!document) {
      markWriteLanded?.();
      return;
    }

    void save(document).finally(() => markWriteLanded?.());
  };

  /** Hold this state for the next flush, restarting the debounce. */
  const schedule = (state: DesignStoreState) => {
    pending.document = { design: state.design, workload: state.workload };
    pending.markWriteLanded ??= markWritePending();
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = setTimeout(flush, debounceMs);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    const hasDesignChanged = state.design !== previous.design;
    const hasWorkloadChanged = state.workload !== previous.workload;
    if (!hasDesignChanged && !hasWorkloadChanged) return;

    schedule(state);
  });

  /*
   * A tab going away is the moment the pending write is most likely to be the
   * only copy.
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
