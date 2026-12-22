/** What the panels that open beside the inspector share: their timing, their place and their focus. */

export const HOVER_OPEN_DELAY_MS = 300;
export const HOVER_CLOSE_DELAY_MS = 200;

const HIDDEN = '[hidden], [inert], [aria-hidden="true"]';
// A popup's focus guards are tabbable spans that move the focus on their own.
const FOCUS_GUARD = "[data-base-ui-focus-guard]";
export const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * On the board side, at the inspector's padding and 8 px beyond it. A panel never opens over the
 * inspector: without room on the board side it stays and overflows.
 */
export const BESIDE_THE_INSPECTOR = {
  side: "left",
  sideOffset: 24,
  collisionAvoidance: { side: "none", align: "shift", fallbackAxisSide: "none" },
} as const;

/** One panel at a time: a panel that opens closes the others. */
export const openListeners = new Set<(openerId: string) => void>();

/** The next control after `field` in the document's tab order, outside the panel. */
export const focusAfter = (field: HTMLElement, panel: HTMLElement | null): void => {
  const tabbables = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (element) =>
      element === field ||
      (!panel?.contains(element) &&
        element.closest(HIDDEN) === null &&
        !element.matches(":disabled") &&
        !element.matches(FOCUS_GUARD)),
  );
  tabbables[tabbables.indexOf(field) + 1]?.focus();
};
