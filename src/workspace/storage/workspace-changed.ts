const WORKSPACE_CHANGED_EVENT = "kzkt-workspace-changed";

/** Tells every list on this page to read its workspace again, after a change that no list made. */
export const announceWorkspaceChanged = (): void => {
  window.dispatchEvent(new Event(WORKSPACE_CHANGED_EVENT));
};

/** Calls `read` after each announcement. Returns the unsubscribe. */
export const subscribeToWorkspaceChanged = (read: () => void): (() => void) => {
  window.addEventListener(WORKSPACE_CHANGED_EVENT, read);
  return () => {
    window.removeEventListener(WORKSPACE_CHANGED_EVENT, read);
  };
};
