import { SELECTION_ACTIONS_ATTRIBUTE } from "./inspector/selection-actions-menu";

/**
 * The menu of the selection at the top of the inspector, where focus goes when what held it is gone.
 * `null` where the inspector is not open.
 */
export const findSelectionActions = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[${SELECTION_ACTIONS_ATTRIBUTE}]`);
