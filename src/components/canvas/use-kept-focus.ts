"use client";

import { useEffect } from "react";

import { BOTTOM_PANEL_ATTRIBUTE, findBottomPanelTab } from "./find-bottom-panel-tab";
import { findFocusForSelection } from "./find-selection-actions";

/** A menu or a dialog that closes gives the focus back by itself, and has done so after this. */
const SETTLE_MS = 100;

interface HeldFocus {
  control: HTMLElement;
  isInBottomPanel: boolean;
}

/**
 * Keeps the focus near a control that goes away with what it was about: the link of an edge that was
 * deleted, or the menu of a node. A browser gives such a focus to the page, and the next Tab starts
 * at the top of it.
 *
 * Only for a focus that shows, which is one of the keyboard. After a press with the pointer the page
 * keeps it, because some keys of the board ask for that.
 */
export const useKeptFocus = (): void => {
  useEffect(() => {
    const held: { focus?: HeldFocus | undefined; timer?: ReturnType<typeof setTimeout> } = {};

    const handleFocus = ({ target }: FocusEvent) => {
      const isShown = target instanceof HTMLElement && target.matches(":focus-visible");
      const isInBottomPanel = isShown && target.closest(`[${BOTTOM_PANEL_ATTRIBUTE}]`) !== null;
      held.focus = isShown ? { control: target, isInBottomPanel } : undefined;
    };
    const handleChange = () => {
      const lost = held.focus;
      if (lost === undefined || lost.control.isConnected) return;

      held.focus = undefined;
      clearTimeout(held.timer);
      held.timer = setTimeout(() => {
        if (document.activeElement !== document.body) return;
        const place = lost.isInBottomPanel ? findBottomPanelTab() : findFocusForSelection();
        place?.focus();
      }, SETTLE_MS);
    };

    const observer = new MutationObserver(handleChange);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", handleFocus);
    return () => {
      clearTimeout(held.timer);
      observer.disconnect();
      document.removeEventListener("focusin", handleFocus);
    };
  }, []);
};
