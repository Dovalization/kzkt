import { z } from "zod";

import { Design } from "@/design/design";
import { WorkloadSpec } from "@/simulation/workload";

/**
 * The one-time handoff from `/import` to `/draft`.
 *
 * `sessionStorage`, not `idb-keyval` — this is a same-tab, one-navigation
 * relay, not persistence. `autosave.ts` picks the document up into IndexedDB
 * itself the moment the draft's store holds it, the same way it would for
 * anything else typed onto the canvas by hand.
 */

const PENDING_IMPORT_KEY = "sdc:pending-import";

const PendingImport = z.object({ design: Design, workload: WorkloadSpec.optional() });
export type PendingImport = z.infer<typeof PendingImport>;

/** Written by `/import`'s confirm step, immediately before navigating to `/draft`. */
export function stashPendingImport(document: PendingImport): void {
  window.sessionStorage.setItem(PENDING_IMPORT_KEY, JSON.stringify(document));
}

/**
 * Read and cleared in one call, so a reload of `/draft` afterward behaves
 * like any other draft rather than re-consuming the same import forever.
 *
 * `typeof window === "undefined"` guards the server render — client
 * components still run once during SSR, where there is no `sessionStorage`
 * to read, and the client's own render (which does have one) is what
 * actually resolves this.
 *
 * A malformed or missing entry reads as "nothing pending" rather than as a
 * crash — the same posture `restoreDocument` takes toward whatever
 * `idb-keyval` hands back, applied to a boundary that is, if anything, less
 * trustworthy: nothing stops a browser extension or a stale tab from having
 * written something else under this key.
 */
export function takePendingImport(): PendingImport | null {
  if (typeof window === "undefined") return null;

  const raw = window.sessionStorage.getItem(PENDING_IMPORT_KEY);
  if (!raw) return null;
  window.sessionStorage.removeItem(PENDING_IMPORT_KEY);

  try {
    const parsed = PendingImport.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
