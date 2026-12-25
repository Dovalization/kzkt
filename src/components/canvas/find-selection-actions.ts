import { SELECTION_ACTIONS_ATTRIBUTE } from "./inspector/selection-actions-menu";
import { INSPECTOR_TOGGLE_ATTRIBUTE } from "./inspector-toggle";

/**
 * Where focus goes when what held it is gone: the menu of the selection at the top of the
 * inspector, or the control that shows the inspector where it is closed.
 */
export const findFocusForSelection = (): HTMLElement | null => {
  const actions = document.querySelector<HTMLElement>(`[${SELECTION_ACTIONS_ATTRIBUTE}]`);
  // A closed inspector keeps its content off the screen.
  const isOnScreen = actions !== null && actions.closest("[data-state=collapsed]") === null;
  if (isOnScreen) return actions;

  return document.querySelector<HTMLElement>(`[${INSPECTOR_TOGGLE_ATTRIBUTE}]`);
};
