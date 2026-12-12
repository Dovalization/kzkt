import { getWheelZoomFactor, panCamera, zoomCamera } from "@/board/camera";

import type { Camera, Point, Projector } from "@/board/projection";

/**
 * The wheel, translated into a camera.
 *
 * Its own module for the reason `click-target`, `hover-target` and
 * `context-target` are, and the cleanest of the four: this is the only input
 * that touches nothing but the camera. No selection, no design, no commands,
 * no registry, no hit test.
 *
 * Pure, so both branches are answerable without a pointer or a DOM.
 */

/** What the wheel says, once the DOM event has been read. */
export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** A trackpad pinch arrives as a ctrl-wheel; cmd is the mouse-user's zoom. */
  kind: "zoom" | "pan";
  /** Where the pointer is, which is what a zoom is anchored on. */
  at: Point;
}

export const buildCameraAfterWheel = (
  camera: Camera,
  projector: Projector,
  screenSize: { width: number; height: number },
  wheel: WheelInput,
): Camera => {
  if (wheel.kind === "zoom") {
    return zoomCamera(camera, screenSize, wheel.at, getWheelZoomFactor(wheel.deltaY));
  }

  /*
   * Plain wheel pans, which is the trackpad-first default: two-finger scroll is
   * a pan gesture people already have in their hands. A mouse user who expects
   * wheel-to-zoom holds cmd.
   *
   * The anchor is arbitrary square-on and the centre is only the tidiest one:
   * scale is uniform across the plane, so any two screen points a delta apart
   * unproject to the same world delta. Under the pitched camera it mattered —
   * the centre was the point guaranteed to be below the horizon — and that is
   * the only reason this reads like a choice.
   */
  const centre = { x: screenSize.width / 2, y: screenSize.height / 2 };

  return panCamera(camera, projector, centre, {
    x: centre.x - wheel.deltaX,
    y: centre.y - wheel.deltaY,
  });
};
