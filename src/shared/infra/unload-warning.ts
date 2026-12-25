/**
 * The browser's own "Leave site?" prompt, while a write to this browser's storage is pending, or
 * while the browser refuses to store what is on the page.
 *
 * IndexedDB takes a few milliseconds to write, and a page that goes before then loses the write.
 * The prompt is the browser's, so the app adds no words of its own, and a browser shows it only
 * after somebody has used the page.
 */

const pendingWrites = { count: 0, isWarningDropped: false };
/** What asks for the prompt: a write that is pending, and work that the browser refused to store. */
const warnings = { count: 0 };
const waitingForLanding: Array<() => void> = [];

const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
  if (!pendingWrites.isWarningDropped) event.preventDefault();
};

/** For a page that must go, whatever is pending. It cannot be taken back. */
export const removeUnloadWarning = (): void => {
  pendingWrites.isWarningDropped = true;
};

const runOnce = (work: () => void): (() => void) => {
  const progress = { isDone: false };
  return () => {
    if (progress.isDone) return;
    progress.isDone = true;
    work();
  };
};

/**
 * Says that work on the page is not stored, because the browser refused it, and returns what says
 * that it is stored now. It is not a pending write: nothing may wait for it, because a browser with
 * no space can refuse for ever.
 */
export const markUnsavedWork = (): (() => void) => {
  if (warnings.count === 0) globalThis.addEventListener?.("beforeunload", handleBeforeUnload);
  warnings.count += 1;
  return runOnce(() => {
    warnings.count -= 1;
    if (warnings.count > 0) return;
    globalThis.removeEventListener?.("beforeunload", handleBeforeUnload);
  });
};

/** Says a write is pending, and returns what says it landed. Calling that twice counts once. */
export const markWritePending = (): (() => void) => {
  const releaseWarning = markUnsavedWork();
  pendingWrites.count += 1;
  return runOnce(() => {
    releaseWarning();
    pendingWrites.count -= 1;
    if (pendingWrites.count > 0) return;
    for (const resolve of waitingForLanding.splice(0)) resolve();
  });
};

/** Resolves when no write is pending, at once if none is. */
export const waitForPendingWrites = (): Promise<void> =>
  pendingWrites.count === 0
    ? Promise.resolve()
    : new Promise((resolve) => {
        waitingForLanding.push(resolve);
      });
