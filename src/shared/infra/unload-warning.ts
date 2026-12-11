/**
 * The browser's own "Leave site?" prompt, while a write to this browser's storage is pending.
 *
 * IndexedDB takes a few milliseconds to write, and a page that goes before then loses the write.
 * The prompt is the browser's, so the app adds no words of its own, and a browser shows it only
 * after somebody has used the page.
 */

const pendingWrites = { count: 0 };

const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

/** Says a write is pending, and returns what says it landed. Calling that twice counts once. */
export const markWritePending = (): (() => void) => {
  if (pendingWrites.count === 0) globalThis.addEventListener?.("beforeunload", handleBeforeUnload);
  pendingWrites.count += 1;

  const landed = { isDone: false };
  return () => {
    if (landed.isDone) return;
    landed.isDone = true;
    pendingWrites.count -= 1;
    if (pendingWrites.count === 0)
      globalThis.removeEventListener?.("beforeunload", handleBeforeUnload);
  };
};
