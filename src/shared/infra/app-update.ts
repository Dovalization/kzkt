import { waitForPendingWrites } from "@/shared/infra/unload-warning";

/**
 * A page from an earlier deployment calls a Server Action that the new deployment does not have,
 * and Next throws `UnrecognizedActionError`. A reload fixes it. The project has no skew
 * protection, so the page reloads itself, once, and says so after the reload.
 */

const RELOAD_MARK = "kzkt.reloaded-for-update";
const NOTICE_MARK = "kzkt.reloaded-for-update.noticed";
const RELOAD_WINDOW_MS = 60_000;
const NOTICE_WINDOW_MS = 30_000;

const claimedInThisPage = { value: false };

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

/** The claim for this page load. A second call in the same page gets the same answer. */
export const claimReloadInThisPage = (): boolean => {
  if (claimedInThisPage.value) return true;
  try {
    claimedInThisPage.value = claimReloadForUpdate(globalThis.sessionStorage, Date.now());
  } catch {
    // A browser that refuses session storage gets no automatic reload, and the page offers one.
    return false;
  }
  return claimedInThisPage.value;
};

/** Reloads once each pending write to this browser's storage has landed. */
export const requestReloadForUpdate = async (): Promise<void> => {
  await waitForPendingWrites();
  globalThis.location.reload();
};

/**
 * Whether this page load follows a reload for an update that nobody has been told about yet, and
 * the mark that says they now have. A plain visit later finds an old claim or a noticed one.
 */
export const claimUpdateNotice = (storage: Storage, nowMs: number): boolean => {
  const reloadMark = storage.getItem(RELOAD_MARK);
  const reloadMs = Number(reloadMark);
  if (reloadMark === null || !Number.isFinite(reloadMs)) return false;
  if (nowMs < reloadMs || nowMs - reloadMs > NOTICE_WINDOW_MS) return false;
  if (storage.getItem(NOTICE_MARK) === reloadMark) return false;
  storage.setItem(NOTICE_MARK, reloadMark);
  return true;
};
