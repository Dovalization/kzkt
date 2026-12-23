/**
 * Everything a person does to a page, stopped before the page sees it. In the capture phase on
 * `window`, because the board listens there for its keys.
 */
const INPUT_EVENTS = [
  "keydown",
  "keyup",
  "beforeinput",
  "pointerdown",
  "pointermove",
  "pointerup",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "paste",
  "cut",
  "drop",
] as const;

const stopEvent = (event: Event): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/**
 * Covers the page with `words` and takes no more input, for a page that is about to go. What
 * somebody typed into a field is written first, because a field writes when it loses the focus.
 */
export const stopPageInput = (words: string): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

  for (const type of INPUT_EVENTS) {
    window.addEventListener(type, stopEvent, { capture: true, passive: false });
  }

  const cover = document.createElement("div");
  cover.dataset["slot"] = "page-cover";
  cover.setAttribute("role", "status");
  cover.className =
    "fixed inset-0 z-100 flex items-center justify-center bg-background text-sm text-muted-foreground";
  cover.textContent = words;
  document.body.append(cover);
};
