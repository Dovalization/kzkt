import type { InteractionStore } from "@/board/store";

/** The palette's shortcut. The physical key, because Shift and a Mac layout change what it writes. */
export const isPaletteShortcut = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && event.shiftKey && event.code === "KeyP";

/** Each modal window of the app is a `DialogContent`. A popover, a menu and a tooltip are not. */
const OPEN_DIALOG = "[data-slot=dialog-content]";

/**
 * Calls `onKey` with the keys that are for the board. The canvas cannot have the focus, so they are
 * read on the window, and there a key that somebody presses in a dialog arrives too. None of those is
 * for the board, because nobody sees an edit behind a dialog. Only the shortcut that opened the
 * palette closes it as well.
 */
export const subscribeToBoardKeys = (
  interaction: InteractionStore,
  onKey: (event: KeyboardEvent) => void,
): (() => void) => {
  const handleKey = (event: KeyboardEvent) => {
    const isForPalette = interaction.getState().isPaletteOpen && isPaletteShortcut(event);
    if (isForPalette || document.querySelector(OPEN_DIALOG) === null) onKey(event);
  };

  window.addEventListener("keydown", handleKey);
  return () => {
    window.removeEventListener("keydown", handleKey);
  };
};
