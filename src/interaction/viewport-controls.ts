import { panCamera, rotateCamera, tiltCamera, wheelZoomFactor, zoomCamera } from "@/engine/camera";
import { nodesInScreenRect, pickNodeAt, screenRectFrom } from "@/engine/picking";
import { createProjector, type Point } from "@/engine/projection";
import { type InteractionStore, toggled } from "@/store/interaction-store";
import { type SceneStore } from "@/store/scene-store";

/**
 * Pointer and wheel input, translated into camera moves and selection.
 *
 * Deliberately the only module that knows about DOM events. Everything it
 * calls — the camera moves, the hit tests — is a pure function of a camera, a
 * projector and a scene, so the hard parts are testable without a pointer and
 * this file stays a translation layer rather than a place logic accumulates.
 * The reference implementation put all of it in one 1500-line controller that
 * also mutated the document and called the renderer; that is the shape being
 * avoided, not the behaviour.
 */

/** Below this a drag is a click. Without it every click runs a zero-area marquee. */
const MOVE_THRESHOLD = 4;

const TILT_SPEED = 0.005;
const ROTATE_SPEED = 0.004;

export interface ViewportControlsOptions {
  host: HTMLElement;
  interaction: InteractionStore;
  scene: SceneStore;
}

export function attachViewportControls({
  host,
  interaction,
  scene,
}: ViewportControlsOptions): () => void {
  const screenSize = () => ({ width: host.clientWidth, height: host.clientHeight });

  const projector = () => createProjector(interaction.getState().camera, screenSize());

  const localPoint = (event: PointerEvent | WheelEvent): Point => {
    const bounds = host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const onPointerDown = (event: PointerEvent) => {
    const point = localPoint(event);
    host.setPointerCapture(event.pointerId);

    // Middle-drag pans. There is no middle button on a trackpad, which is why
    // two-finger scroll pans as well rather than instead.
    if (event.button === 1) {
      interaction.getState().setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    if (event.button !== 0) return;

    const hit = pickNodeAt(scene.getState().scene, projector(), point);
    if (hit) {
      const { selection, setSelection } = interaction.getState();
      setSelection(event.shiftKey ? toggled(selection, hit) : [hit]);
      return;
    }

    interaction.getState().setGesture({
      kind: "marquee",
      fromScreen: point,
      toScreen: point,
      base: event.shiftKey ? interaction.getState().selection : new Set(),
    });
  };

  const onPointerMove = (event: PointerEvent) => {
    const { gesture, setGesture, setCamera, camera } = interaction.getState();
    if (gesture.kind === "idle") return;

    const point = localPoint(event);

    if (gesture.kind === "pan") {
      setCamera(panCamera(camera, projector(), gesture.lastScreen, point));
      setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    setGesture({ ...gesture, toScreen: point });
  };

  const onPointerUp = (event: PointerEvent) => {
    const { gesture, setGesture, setSelection } = interaction.getState();
    if (gesture.kind === "idle") return;

    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    setGesture({ kind: "idle" });

    if (gesture.kind !== "marquee") return;

    const travelled = Math.hypot(
      gesture.toScreen.x - gesture.fromScreen.x,
      gesture.toScreen.y - gesture.fromScreen.y,
    );

    // A marquee that never moved is a click on empty canvas — which clears the
    // selection, or preserves it under shift, both of which fall out of `base`.
    const inside =
      travelled > MOVE_THRESHOLD
        ? nodesInScreenRect(
            scene.getState().scene,
            projector(),
            screenRectFrom(gesture.fromScreen, gesture.toScreen),
          )
        : [];

    setSelection([...gesture.base, ...inside]);
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();

    const { camera, setCamera } = interaction.getState();
    const size = screenSize();

    // A trackpad pinch arrives as a ctrl-wheel. That is the platform's contract
    // rather than a guess, and it is why pinch works without detecting hardware.
    if (event.ctrlKey || event.metaKey) {
      setCamera(zoomCamera(camera, size, localPoint(event), wheelZoomFactor(event.deltaY)));
      return;
    }

    if (event.altKey) {
      // One trackpad gesture always carries both deltas, so route by the
      // dominant axis or a diagonal swipe tilts and spins at once.
      setCamera(
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? rotateCamera(camera, event.deltaX * ROTATE_SPEED)
          : tiltCamera(camera, -event.deltaY * TILT_SPEED),
      );
      return;
    }

    // Plain wheel pans, which is the trackpad-first default: two-finger scroll
    // is a pan gesture people already have in their hands. A mouse user who
    // expects wheel-to-zoom holds cmd. Anchored at the screen centre because
    // that point is always below the horizon.
    const centre = { x: size.width / 2, y: size.height / 2 };
    setCamera(
      panCamera(camera, projector(), centre, {
        x: centre.x - event.deltaX,
        y: centre.y - event.deltaY,
      }),
    );
  };

  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerup", onPointerUp);
  host.addEventListener("pointercancel", onPointerUp);
  // Not passive: the whole point is to stop the page scrolling under the board.
  host.addEventListener("wheel", onWheel, { passive: false });

  return () => {
    host.removeEventListener("pointerdown", onPointerDown);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerup", onPointerUp);
    host.removeEventListener("pointercancel", onPointerUp);
    host.removeEventListener("wheel", onWheel);
  };
}
