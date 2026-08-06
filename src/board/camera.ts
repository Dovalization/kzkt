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
  const fromGround = projector.unprojectGround(fromScreen);
  const toGround = projector.unprojectGround(toScreen);
  // Above the vanishing line there is no ground point to hold on to.
  if (!fromGround || !toGround) return camera;

  return {
    ...camera,
    focusX: camera.focusX + fromGround.x - toGround.x,
    focusY: camera.focusY + fromGround.y - toGround.y,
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

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * A tenth of the fitted zoom, kept back so the framing has an edge rather than
 * ending exactly at one.
 *
 * This was `0.5` for as long as the function had no callers. Under the pitched
 * camera that was not margin at all — perspective compressed depth, so a tight
 * fit put the far edge on the vanishing line, and halving the zoom was how the
 * content stayed off it. Square-on there is no vanishing line, and the comment
 * here already said the looseness was "what it always really was": margin.
 *
 * It survived the camera reversal because nothing called it. The first caller
 * showed what half a zoom actually costs — a four-node chain, which fits a
 * laptop viewport at 0.8, framed at 0.4 with its own labels unreadable.
 */
const FIT_MARGIN = 0.9;

/**
 * Frame a set of world bounds.
 *
 * Centred, which was also different under the pitched camera: the focus was
 * pushed past the centre toward the far edge so content sat in the lower half
 * with the receding grid above it. Square-on that offset would just be a design
 * that looks misaligned.
 */
export function fitCamera(camera: Camera, bounds: WorldBounds, screen: ScreenSize): Camera {
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);

  return {
    ...camera,
    focusX: (bounds.minX + bounds.maxX) / 2,
    focusY: (bounds.minY + bounds.maxY) / 2,
    zoom: clampZoom(Math.min(screen.width / width, screen.height / height) * FIT_MARGIN),
  };
}
