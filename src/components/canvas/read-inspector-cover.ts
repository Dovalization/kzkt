/**
 * What the inspector covers at the right of the board, in screen pixels. The click that asks for
 * a reveal also selects the subject, which opens the inspector, so its width counts whether it is
 * open yet or not.
 */
export const readInspectorCoverPx = (): number =>
  document.querySelector<HTMLElement>('[data-slot="sidebar-container"]')?.offsetWidth ?? 0;
