import type { Design } from "@/design/design";
import type { DesignStore } from "@/design/store";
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
 */
export function startCloudAutosave(
  store: DesignStore,
  save: (design: Design, workload: WorkloadSpec) => Promise<void>,
  options: CloudAutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  // The one piece of mutable state here, isolated behind a const-owned object.
  const pending: {
    timer: ReturnType<typeof setTimeout> | null;
    document: { design: Design; workload: WorkloadSpec } | null;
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

    void save(document.design, document.workload);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;

    pending.document = { design: state.design, workload: state.workload };
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = setTimeout(flush, debounceMs);
  });

  return () => {
    flush();
    unsubscribe();
  };
}
