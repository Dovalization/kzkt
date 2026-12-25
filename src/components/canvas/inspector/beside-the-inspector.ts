/** What the panels that open beside the inspector share: their timing, their place and their focus. */

export const HOVER_OPEN_DELAY_MS = 300;
export const HOVER_CLOSE_DELAY_MS = 300;

const HIDDEN = '[hidden], [inert], [aria-hidden="true"]';
// A popup's focus guards are tabbable spans that move the focus on their own.
const FOCUS_GUARD = "[data-base-ui-focus-guard]";
export const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The inspector's card, inside the 8 px the floating sidebar keeps around it. */
const INSPECTOR_CARD = "[data-slot=sidebar-inner]";
const INSPECTOR_CELL = "[data-slot=sidebar-container]";
const PANEL_GAP_PX = 8;
/** Half the height of a panel's title bar, `PanelCardHeader`'s `min-h-10`. */
const TITLE_BAR_MIDDLE_PX = 20;

interface AlignData {
  anchor: { height: number };
}

/** The board between the traffic strip and the bottom panel, left of the inspector. */
const findBoardBoundary = (row: Element | null): DOMRect | "clipping-ancestors" => {
  const cell = row?.closest(INSPECTOR_CELL)?.getBoundingClientRect();
  if (!cell) return "clipping-ancestors";
  return new DOMRect(0, cell.top, cell.left + cell.width, cell.height);
};

/**
 * Where every panel beside the inspector stands: 8 px left of the inspector, with its title bar level
 * with the middle of the row that opened it. It moves only to stay on the board, and never over the
 * upper bar, the traffic strip or the bottom panel. Without room on the board side it stays and
 * overflows, rather than open over the inspector. Read when the panel opens, because the board's
 * edges are measured then.
 */
export const placeBesideTheInspector = (row: Element | null) => {
  return {
    anchor: {
      getBoundingClientRect: (): DOMRect => {
        const rowRect = row?.getBoundingClientRect();
        const card = row?.closest(INSPECTOR_CARD)?.getBoundingClientRect();
        if (!rowRect) return new DOMRect();
        if (!card) return rowRect;
        return new DOMRect(card.left, rowRect.top, card.width, rowRect.height);
      },
      // The scrolling parents of the row move the panel with it.
      contextElement: row ?? undefined,
    },
    side: "left",
    sideOffset: PANEL_GAP_PX,
    align: "start",
    alignOffset: ({ anchor }: AlignData) => anchor.height / 2 - TITLE_BAR_MIDDLE_PX,
    collisionAvoidance: { side: "none", align: "shift", fallbackAxisSide: "none" },
    collisionBoundary: findBoardBoundary(row),
    collisionPadding: PANEL_GAP_PX,
  } as const;
};

export type PanelPlace = ReturnType<typeof placeBesideTheInspector>;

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
