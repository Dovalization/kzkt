import { waitForPendingWrites } from "@/shared/infra/unload-warning";

/**
 * A page from an earlier deployment calls a Server Action that the new deployment does not have,
 * and Next throws `UnrecognizedActionError`. A reload fixes it. The project has no skew
 * protection, so the page reloads itself, once.
 */

const RELOAD_MARK = "kzkt.reloaded-for-update";
const RELOAD_WINDOW_MS = 60_000;

/**
 * Whether this page may reload for an update now, and the mark that says it did. A second claim
 * within a minute is refused, so a page that fails again after its reload shows the error page
 * rather than reloading for ever. The mark is a time in this tab's storage, not Design data.
 */
export const claimReloadForUpdate = (storage: Storage, nowMs: number): boolean => {
  const lastReloadMs = Number(storage.getItem(RELOAD_MARK));
  if (Number.isFinite(lastReloadMs) && nowMs - lastReloadMs < RELOAD_WINDOW_MS) return false;
  storage.setItem(RELOAD_MARK, String(nowMs));
  return true;
};

/** Reloads once each pending write to this browser's storage has landed. False when refused. */
export const requestReloadForUpdate = async (): Promise<boolean> => {
  try {
    if (!claimReloadForUpdate(globalThis.sessionStorage, Date.now())) return false;
  } catch {
    // A browser that refuses session storage gets no automatic reload, and the page offers one.
    return false;
  }
  await waitForPendingWrites();
  globalThis.location.reload();
  return true;
};
