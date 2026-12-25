export const BOTTOM_PANEL_ATTRIBUTE = "data-bottom-panel";

/** The open tab of the panel at the bottom, Issues or History. It stays when a line of its list goes. */
export const findBottomPanelTab = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[${BOTTOM_PANEL_ATTRIBUTE}] [role=tab][aria-selected=true]`);
