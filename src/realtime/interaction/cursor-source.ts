import { createProjector } from "@/board/projection";

import type { Camera, Point } from "@/board/projection";

/**
 * The pointer, as something other people can see.
 *
 * In `realtime/interaction/` because that is where the fence decision put
 * anything pointer-driven (`docs/MILESTONE-17.md`, "The context fence, answered
 * rather than deferred"). It publishes and nothing else: the throttle to 5Hz is
 * the store's, deliberately, so a second caller cannot spend the budget.
 *
 * **A second listener rather than a hook into `viewport-controls`.** The board's
 * controls are already the busiest function in the app and they exist to resolve
 * a gesture; threading a realtime concern through them would put a socket in the
 * one module whose job is deciding what the pointer is doing locally. The cost
 * is one extra `pointermove` handler and one extra unprojection per move, both
 * of which are arithmetic — and this handler does no picking at all, which is
 * what actually costs anything in the other one.
 */

export interface CursorSourceOptions {
  host: HTMLElement;
  /** Read per event, not captured: the camera moves and a stale one lies. */
  camera: () => Camera;
  /**
   * Where the pointer is in WORLD space, or `undefined` when it has left the
   * board. The store decides how often this reaches the wire.
   */
  publish: (at: Point | undefined) => void;
}

/**
 * Publish this pointer's world position while it is over the board.
 *
 * Returns a detach function. Publishing `undefined` on the way out matters more
 * than it looks: without it a cursor freezes wherever its owner last was and
 * stays there, which reads as a person standing over a node rather than as a
 * person who went to another tab.
 */
export function attachCursorSource({ host, camera, publish }: CursorSourceOptions): () => void {
  const localPoint = (event: PointerEvent): Point => {
    const bounds = host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const onPointerMove = (event: PointerEvent) => {
    // The canvas only. The host also holds the HTML tooltips, and a pointer over
    // one of those is over the board as far as the person is concerned but is
    // not over a board POSITION anyone else should be shown.
    if (!(event.target instanceof HTMLCanvasElement)) {
      publish(undefined);
      return;
    }

    const projector = createProjector(camera(), {
      width: host.clientWidth,
      height: host.clientHeight,
    });
    // World space, so the cursor stays on the board point its owner is over
    // rather than on a screen position that means something different to
    // somebody whose camera is elsewhere.
    publish(projector.unprojectGround(localPoint(event)) ?? undefined);
  };

  const onPointerLeave = () => {
    publish(undefined);
  };

  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerleave", onPointerLeave);
  // A hidden tab still fires nothing, but a tab switched away from fires no
  // `pointerleave` either — the pointer simply stops moving. Without this your
  // cursor outlives your attention by however long you are gone.
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") publish(undefined);
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
