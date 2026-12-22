import { useEffect } from "react";

const OPEN_GIT_PANEL = "kzkt:open-git-panel";

/** Asks for the git panel from a message, which is mounted outside the canvas. */
export const openGitPanel = (): void => {
  window.dispatchEvent(new Event(OPEN_GIT_PANEL));
};

export const useGitPanelRequest = (open: () => void): void => {
  useEffect(() => {
    window.addEventListener(OPEN_GIT_PANEL, open);
    return () => {
      window.removeEventListener(OPEN_GIT_PANEL, open);
    };
  }, [open]);
};

/** The next step of a message about work that is not committed: the panel with the commit form. */
export const COMMIT_ACTION = { children: "Commit", onClick: openGitPanel };
