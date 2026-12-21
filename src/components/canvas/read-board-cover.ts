import { TRAFFIC_STRIP_HEIGHT_PROPERTY } from "./traffic-strip";

/**
 * What the inspector covers at the right of the board, in screen pixels. The click that asks for
 * a reveal also selects the subject, which opens the inspector, so its width counts whether it is
 * open yet or not.
 */
export const readInspectorCoverPx = (): number =>
  document.querySelector<HTMLElement>('[data-slot="sidebar-container"]')?.offsetWidth ?? 0;

/**
 * What the traffic strip covers at the top of the board, in screen pixels. It reports its height
 * as a custom property on the canvas grid, which the board's host inherits, and it is zero while
 * the strip is shut.
 */
export const getCoveredTopPx = (host: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(host).getPropertyValue(TRAFFIC_STRIP_HEIGHT_PROPERTY)) || 0;
