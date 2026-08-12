import { pendingHistory } from "@/design/store";

import type { Design } from "@/design/design";
import type { HistoryEntry } from "@/design/history";
import type { DesignStore, PersistedRow } from "@/design/store";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * Cloud-backed autosave (`docs/MILESTONE-9.md`, Phase 9).
 *
 * This file was `idb-keyval`-backed local persistence before Phase 9 — the
 * save that had to work signed out, offline, with no OAuth app registered.
 * That invariant is reversed; there is no local half left to fall back to,
 * and "save while you work" now means a debounced Server Action call.
 *
 * Extracted as a shared function rather than duplicated a third time: the
 * scenario-continuity autosave `design-provider.tsx` built in step 1 (Rule of
 * Three) was deliberately a copy of this file's old debounce logic rather
 * than a shared call to it, on the reasoning that two occurrences of the same
 * shape should stay duplicated. A named design's own autosave is the third —
 * where the rule says to stop duplicating and share it. `design-provider.tsx`
 * now calls this for both cases, each with its own `save` function.
 */

export interface CloudAutosaveOptions {
  debounceMs?: number;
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
 * and return a function that stops.
 *
 * Subscribed to the store directly rather than through a component. The
 * renderer already subscribes outside React so drags stay at 60Hz, and routing
 * a background write through a render pass would couple persistence to
 * something it has nothing to do with.
 *
 * Stopping flushes rather than cancelling. The pending write is the last
 * `debounceMs` of someone's work, and a teardown is exactly when it is most
 * likely to be the only copy.
 *
 * Failures are swallowed rather than surfaced — `save` is a Server Action call
 * over the network, and a background autosave has nowhere to report to that
 * would not interrupt the person still editing. A caller that needs to know
 * still can: `save` itself is free to `console.warn` on a failed `Result`.
 *
 * **`save` reports whether it landed, and only then are its entries marked
 * persisted.** Never optimistically: a failed write has to leave them pending
 * so the next flush re-sends them, or they are lost from the record while still
 * being in the document. Re-sending is safe because positions are assigned
 * server-side and the tip check refuses anything that would land twice.
 */
export function startCloudAutosave(
  store: DesignStore,
  save: (document: AutosaveDocument) => Promise<PersistedRow[] | null>,
  options: CloudAutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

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

    /*
     * The rows the save assigned, not a tip this side computed.
     *
     * `createdAt` is Postgres's — a peer files a relayed edit at the timestamp
     * a reload would show it at, rather than at the sender's clock. `null` is a
     * refusal, and leaves everything pending so the next flush re-sends it.
     */
    void save(document).then((persisted) => {
      if (persisted !== null) store.getState().markPersisted(persisted);
    });
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;

    pending.document = {
      design: state.design,
      workload: state.workload,
      history: pendingHistory(state),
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
