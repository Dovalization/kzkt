"use client";

/**
 * Telling this browser's other tabs that the session is gone.
 *
 * **Why anything is needed.** A room socket is authorised once, at the upgrade,
 * and then lives up to thirty minutes. The tab you sign out IN is fine — it
 * navigates away, `RealtimeProvider` unmounts and its cleanup disconnects. Every
 * OTHER tab is not: the cookie is gone browser-wide, so they are signed out and
 * would 401 on any reload, and yet they sit in the roster broadcasting presence
 * and relaying edits until their socket happens to drop. Two of them did exactly
 * that during Phase 17's viewer run (`docs/MILESTONE-17.md`, step 8).
 *
 * **And why it can only ever be cooperative.** Sessions are JWTs
 * (`shared/infra/auth.ts`), so signing out deletes a cookie and leaves no
 * server-side record to revoke — the server cannot tell a signed-out connection
 * from a signed-in one, and no heartbeat check can be written that would. This
 * closes the honest case, which is the one that actually happens: you signed
 * out and expect your other tabs to stop. It does nothing against a client that
 * wants to hold its socket open, and the thirty-minute ceiling remains the
 * backstop for that. Role revocation is the half that IS enforceable, and is
 * enforced — see `openSession`'s `revalidate`.
 *
 * `BroadcastChannel` rather than a `storage` event: it stores nothing, so there
 * is no key to clean up and nothing to reconcile with invariant 12. A message
 * is never delivered to the context that posted it, which is what keeps the
 * signing-out tab from handling its own announcement.
 */

const CHANNEL = "kzkt-session";

/** Absent during SSR, and in any browser old enough not to have it. */
const channel = (): BroadcastChannel | null =>
  typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);

/** Say that this browser no longer has a session. Safe to call anywhere. */
export function announceSignOut(): void {
  const posting = channel();
  if (posting === null) return;
  posting.postMessage("signed-out");
  posting.close();
}

/**
 * Run `onSignOut` when another tab in this browser signs out. Returns the
 * function that stops listening.
 *
 * A no-op teardown when there is no channel, so a caller's cleanup path is the
 * same either way.
 */
export function onSignedOutElsewhere(onSignOut: () => void): () => void {
  const listening = channel();
  if (listening === null) return () => undefined;

  const handle = (event: MessageEvent<unknown>) => {
    if (event.data === "signed-out") onSignOut();
  };
  listening.addEventListener("message", handle);

  // Closing is enough: each listener gets its own channel, so there is nothing
  // shared left attached to it.
  return () => listening.close();
}
