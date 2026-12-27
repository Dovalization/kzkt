/**
 * The control with a focus that shows, which is one of the keyboard. Nothing after a press with the
 * pointer: the page keeps the focus then, because some keys of the board work only while it does.
 */
export const findShownFocus = (): HTMLElement | null => {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused.matches(":focus-visible") ? focused : null;
};
