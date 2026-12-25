import { openHomeFresh, openHomeInPlace } from "@/components/auth/open-home-fresh";
import { stopPageInput } from "@/shared/infra/page-input";
import { removeUnloadWarning, waitForPendingWrites } from "@/shared/infra/unload-warning";
import { clearWorkspaceKeys, forgetWorkspaceKeysForGood } from "@/workspace/storage/workspace-key";

/** A write to this browser's storage takes a few milliseconds, and an attempt waits 500 ms for more. */
const WRITE_LIMIT_MS = 1_000;

const UNSAVED_MARK = "kzkt.left-before-a-write-landed";

const leaving = { begun: undefined as Promise<void> | undefined };

/** Whether this page is on its way out after a sign-out. */
export const isLeavingAfterSignOut = (): boolean => leaving.begun !== undefined;

/** Whether every write landed in time. */
const waitForWritesInTime = async (): Promise<boolean> => {
  const timer = { id: undefined as ReturnType<typeof setTimeout> | undefined };
  const timeout = new Promise<false>((resolve) => {
    timer.id = setTimeout(() => {
      resolve(false);
    }, WRITE_LIMIT_MS);
  });
  const landed = waitForPendingWrites().then(() => true as const);
  const isInTime = await Promise.race([landed, timeout]);
  clearTimeout(timer.id);
  return isInTime;
};

/** The mark is for this tab's next page, and names no design. */
const markUnsaved = (): void => {
  try {
    globalThis.sessionStorage.setItem(UNSAVED_MARK, "1");
  } catch {
    // A browser that refuses session storage gets no message.
  }
};

/** Whether this tab left before a write landed, once. */
export const claimUnsavedNotice = (storage: Storage): boolean => {
  const isUnsaved = storage.getItem(UNSAVED_MARK) !== null;
  storage.removeItem(UNSAVED_MARK);
  return isUnsaved;
};

/** Lets the writes under way land, then forgets the keys that they need. */
export const forgetKeysOnceWritten = async (): Promise<boolean> => {
  const isInTime = await waitForWritesInTime();
  clearWorkspaceKeys();
  return isInTime;
};

/**
 * Leaves the page after a sign-out, in this tab or in another one. The page takes no more edits
 * from here on, so nothing can be lost after it, and the browser does not ask "Leave site?", which
 * would hold a private design on the screen. A second call joins the first.
 */
export const openHomeAfterSignOut = (): Promise<void> => {
  leaving.begun ??= (async () => {
    stopPageInput("Signing out…");
    // A browser can keep this page and show it again on Back. It goes to the start page once more.
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) openHomeInPlace();
    });
    const isSaved = await forgetKeysOnceWritten();
    if (!isSaved) markUnsaved();
    // A write that is late can still ask for the key, so the page closes once no write waits.
    void waitForPendingWrites().then(forgetWorkspaceKeysForGood);
    removeUnloadWarning();
    openHomeFresh();
  })();
  return leaving.begun;
};
