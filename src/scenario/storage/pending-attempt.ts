import { z } from "zod";

import { Attempt } from "@/scenario/attempt";

/**
 * The one-time handoff from an unauthenticated submit to a signed-in one.
 *
 * `docs/MILESTONE-9.md`'s step 4: a scenario runs stateless when signed out,
 * so submitting still computes and reveals a verdict locally (interaction is
 * free) but persists nothing. Choosing to save it is the moment that needs a
 * session, and the OAuth round trip that gets one would otherwise drop the
 * in-memory attempt entirely. This bridges exactly that gap, the same shape
 * `design/storage/pending-import.ts` used for import → creation before it was
 * deleted alongside `/draft` in this same phase: `sessionStorage`, not
 * Postgres — a same-tab, one-navigation relay, not persistence.
 */

const PENDING_ATTEMPT_KEY = "sdc:pending-attempt";

const PendingAttempt = z.object({ scenarioId: z.string().min(1), attempt: Attempt });
export type PendingAttempt = z.infer<typeof PendingAttempt>;

/** Written immediately before redirecting to `/sign-in`. */
export function stashPendingAttempt(document: PendingAttempt): void {
  window.sessionStorage.setItem(PENDING_ATTEMPT_KEY, JSON.stringify(document));
}

/**
 * Read and cleared in one call, so landing on this scenario again later
 * — after the attempt this call already consumed was submitted — finds
 * nothing pending rather than re-submitting it forever.
 *
 * A malformed or missing entry reads as "nothing pending" rather than a
 * crash, the same posture `pending-import.ts` took: nothing stops a stale
 * tab or a browser extension from having written something else under this
 * key, and this boundary is trusted even less than that one was.
 */
export function takePendingAttempt(): PendingAttempt | null {
  if (typeof window === "undefined") return null;

  const raw = window.sessionStorage.getItem(PENDING_ATTEMPT_KEY);
  if (!raw) return null;
  window.sessionStorage.removeItem(PENDING_ATTEMPT_KEY);

  try {
    const parsed = PendingAttempt.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
