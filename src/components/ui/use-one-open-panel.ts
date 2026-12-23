import { type RefObject, useEffect, useEffectEvent } from "react";

/** Marks the button of a panel that a press or a focus in it keeps open. */
export const KEPT_ATTRIBUTE = "data-kept";

/** What a panel that opens tells the others, with its button. */
const PANEL_OPENED_EVENT = "panel-opened";

interface OneOpenPanelInput {
  isOpen: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  /** The panel, where a button inside it opens its own and leaves this one open. */
  popupRef?: RefObject<HTMLElement | null>;
  hideForAnother: () => void;
}

/**
 * Whether a panel that a press or a focus keeps is open for another button, so that a hover opens
 * nothing. A button inside a panel opens its own all the same.
 */
export const isAnotherPanelKept = (trigger: Element | null): boolean => {
  const kept = document.querySelector(`[${KEPT_ATTRIBUTE}]`);
  const isInAPanel = trigger?.closest("[data-slot=popover-content]") != null;
  return kept !== null && kept !== trigger && !isInAPanel;
};

/**
 * One panel stands open at a time. A panel that opens tells the others, and they close, unless its
 * button is inside their panel. Base UI keeps a panel that a hover opened while the pointer stays
 * level with it, also when the pointer rests on another button and that one opens.
 */
export function useOneOpenPanel({
  isOpen,
  triggerRef,
  popupRef,
  hideForAnother,
}: OneOpenPanelInput): void {
  const handleAnotherOpened = useEffectEvent((opener: unknown) => {
    const isOpenedFromThisPanel =
      opener instanceof Node && popupRef?.current?.contains(opener) === true;
    if (!isOpenedFromThisPanel) hideForAnother();
  });

  useEffect(() => {
    if (!isOpen) return undefined;
    const trigger = triggerRef.current;
    const handleOpened = (event: Event) => {
      if (event instanceof CustomEvent && event.detail !== trigger)
        handleAnotherOpened(event.detail);
    };
    document.addEventListener(PANEL_OPENED_EVENT, handleOpened);
    document.dispatchEvent(new CustomEvent(PANEL_OPENED_EVENT, { detail: trigger }));
    return () => {
      document.removeEventListener(PANEL_OPENED_EVENT, handleOpened);
      trigger?.removeAttribute(KEPT_ATTRIBUTE);
    };
  }, [isOpen, triggerRef]);
}
