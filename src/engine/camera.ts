import {
  type Camera,
  createProjector,
  type Point,
  type Projector,
  type ScreenSize,
} from "./projection";

/**
 * Camera moves, as pure functions of the camera you have and the gesture.
 *
 * All of them are expressed as *constraints on a world point* rather than as
 * deltas applied to the camera: pan holds the grabbed ground point under the
 * cursor, zoom holds the ground point under the cursor still. Under a pitched
 * camera that distinction is the whole difference between a viewport that
 * feels attached to the board and one that slides — a pixel near the horizon
 * is worth many more world units than one in the foreground, so any move
 * written as "shift focus by k × screen delta" drifts exactly when the
 * perspective is doing the most work.
 */

export const ZOOM_RANGE = { min: 0.25, max: 4 };

/**
 * Interaction's pitch limits, tighter than the projector's.
 *
 * `projection.ts` clamps at `MIN_PITCH` because below it the inverse loses all
 * precision — a numerical floor. These are a usability ceiling on top: at a
 * true 90° the view is a plan and the perspective this whole module exists for
 * is gone, so tilting stops just short.
 */
export const PITCH_RANGE = { min: 0.2, max: (85 * Math.PI) / 180 };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const clampZoom = (zoom: number): number => clamp(zoom, ZOOM_RANGE.min, ZOOM_RANGE.max);

/**
 * Wheel delta to a zoom multiplier, exponentially.
 *
 * Exponential rather than `1 ± k·delta` for two reasons that both show up
 * immediately in the hand: zoom becomes linear in scroll *distance*, so a long
 * swipe covers the same ratio wherever it starts; and it is exactly
 * reversible, so scrolling down then up by the same amount lands back on the
 * zoom you left rather than drifting a few percent each round trip.
 */
export const wheelZoomFactor = (deltaY: number, sensitivity = 0.0015): number =>
  Math.exp(-deltaY * sensitivity);

/**
 * Pan so the ground point under `fromScreen` ends up under `toScreen`.
 *
 * Exact with one projector, which is worth stating because it looks like it
 * should need iteration. `unprojectGround` is `focus + f(screen)` — the focus
 * enters as a pure translation and nothing else — so the camera that satisfies
 * the constraint is `focus + f(from) − f(to)`, both terms measured against the
 * camera already in hand.
 */
export function panCamera(
  camera: Camera,
  projector: Projector,
  fromScreen: Point,
  toScreen: Point,
): Camera {
  const from = projector.unprojectGround(fromScreen);
  const to = projector.unprojectGround(toScreen);
  // Above the vanishing line there is no ground point to hold on to.
  if (!from || !to) return camera;

  return {
    ...camera,
    focusX: camera.focusX + from.x - to.x,
    focusY: camera.focusY + from.y - to.y,
  };
}

/**
 * Zoom about a screen point, leaving the ground under it where it was.
 *
 * Needs two projectors because `f` depends on zoom, but the algebra is the
 * same as `panCamera`: the focus shifts by `f_before(cursor) − f_after(cursor)`.
 *
 * Zooming to the cursor rather than the screen centre is not a nicety. The
 * centre of a pitched view is a long way from where you are working, so
 * centre-zoom walks the thing you are looking at off the screen.
 */
export function zoomCamera(
  camera: Camera,
  screen: ScreenSize,
  cursorScreen: Point,
  factor: number,
): Camera {
  const zoom = clampZoom(camera.zoom * factor);
  if (zoom === camera.zoom) return camera;

  const zoomed: Camera = { ...camera, zoom };
  const before = createProjector(camera, screen).unprojectGround(cursorScreen);
  const after = createProjector(zoomed, screen).unprojectGround(cursorScreen);
  // Zoom still applies when the cursor is above the horizon; only the
  // hold-this-point-still part is unavailable.
  if (!before || !after) return zoomed;

  return {
    ...zoomed,
    focusX: zoomed.focusX + before.x - after.x,
    focusY: zoomed.focusY + before.y - after.y,
  };
}

/**
 * Swing the camera's pitch about the focus.
 *
 * Lowering it toward the horizon is what separates things that overlap from
 * directly above — the reason to have a pitched camera at all rather than a
 * plan view with drop shadows.
 */
export const tiltCamera = (camera: Camera, deltaPitch: number): Camera => ({
  ...camera,
  pitch: clamp(camera.pitch + deltaPitch, PITCH_RANGE.min, PITCH_RANGE.max),
});

/**
 * Turntable the board about the focus.
 *
 * Wrapped into (−π, π] so a few hundred swipes do not accumulate a yaw with no
 * precision left in its low bits.
 */
export function rotateCamera(camera: Camera, deltaYaw: number): Camera {
  const raw = (camera.yaw + deltaYaw) % (Math.PI * 2);
  const yaw = raw > Math.PI ? raw - Math.PI * 2 : raw <= -Math.PI ? raw + Math.PI * 2 : raw;

  return { ...camera, yaw };
}

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Frame a set of world bounds.
 *
 * Two things here are not obvious and both came from watching the reference
 * implementation frame better than a naive fit does. The zoom is deliberately
 * loose, because perspective compresses depth and a tight fit puts the far
 * edge right on the vanishing line. And the focus is pushed *past* the centre
 * toward the far edge, which seats the content in the lower half and leaves
 * the receding grid filling the top — a centred fit looks like a diagram
 * floating in the middle of nothing.
 */
export function fitCamera(camera: Camera, bounds: WorldBounds, screen: ScreenSize): Camera {
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);

  return {
    ...camera,
    focusX: (bounds.minX + bounds.maxX) / 2,
    focusY: (bounds.minY + bounds.maxY) / 2 - height * 0.2,
    zoom: clampZoom(Math.min(screen.width / width, screen.height / height) * 0.5),
  };
}
