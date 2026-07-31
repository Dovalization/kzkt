/**
 * Pinhole projection of a ground plane, pitched toward the camera.
 *
 * Board data stays flat `(x, y)`. This module reinterprets that plane as
 * z = 0 in a 3D world and projects it through a camera pitched down at it, so
 * the grid genuinely converges to a vanishing point rather than faking depth
 * with a skew. `height` lifts a point off the plane — that is what nodes
 * standing on the board will use, and what the floor planes are.
 *
 * Deliberately dependency-free. The inverse is closed-form and exact, not
 * iterative, and `roundTripError` exists so that claim stays testable.
 *
 * ONE convention, stated once: screen y grows downward, world y grows away
 * from the viewer. The flip lives in `project` and `unprojectAt` and NOWHERE
 * else — every other module goes through this seam.
 */

/** Below this the camera is nearly edge-on and the inverse loses all precision. */
const MIN_PITCH = 0.15;
const EPSILON = 1e-9;

/**
 * Focal length in pixels — the camera's field of view, and the one thing zoom
 * does not touch.
 *
 * Zooming moves the camera along the view axis (a dolly) instead of widening
 * the lens. That keeps the vanishing line at a fixed screen height, so the
 * board does not appear to fold as you zoom. It also means `distance` is
 * derived from zoom rather than being an independent camera field.
 */
const FOCAL_LENGTH = 1400;

export interface Camera {
  /** Ground point the camera orbits and looks at. */
  focusX: number;
  focusY: number;
  /** Screen pixels per world unit, at the focus point. */
  zoom: number;
  /** Radians above the ground plane. `Math.PI / 2` is straight down. */
  pitch: number;
  /** Turntable rotation about the focus, in radians. */
  yaw: number;
}

export interface ScreenSize {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Projector {
  project: (world: Point, height?: number) => Point;
  /** Distance along the view axis. Larger is farther away. */
  depthAt: (world: Point, height?: number) => number;
  /** Screen pixels per world unit at that point — for line widths and hit radii. */
  scaleAt: (world: Point, height?: number) => number;
  /** Null above the horizon, where the ray never meets the plane. */
  unprojectAt: (screen: Point, height: number) => Point | null;
  unprojectGround: (screen: Point) => Point | null;
  /** Screen y of the vanishing line. Nothing on the plane projects above it. */
  horizonY: number;
}

export const DEFAULT_CAMERA: Camera = {
  focusX: 0,
  focusY: 0,
  zoom: 1,
  pitch: (55 * Math.PI) / 180,
  yaw: 0,
};

/**
 * Camera distance for a zoom level. Exported because interaction needs it to
 * know when the camera would sink below the top of an elevated node — past
 * that point a ray at that height never meets the plane and unprojection
 * correctly returns null.
 */
export const distanceForZoom = (zoom: number): number => FOCAL_LENGTH / zoom;

const clampPitch = (pitch: number): number =>
  Math.min(Math.max(pitch, MIN_PITCH), Math.PI / 2);

export const createProjector = (camera: Camera, screen: ScreenSize): Projector => {
  const pitch = clampPitch(camera.pitch);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  const sinYaw = Math.sin(camera.yaw);
  const cosYaw = Math.cos(camera.yaw);

  const focal = FOCAL_LENGTH;
  const distance = distanceForZoom(camera.zoom);
  const centerX = screen.width / 2;
  const centerY = screen.height / 2;

  const toEye = (world: Point, height: number) => {
    const dx = world.x - camera.focusX;
    const dy = world.y - camera.focusY;
    const rotatedX = dx * cosYaw - dy * sinYaw;
    const rotatedY = dx * sinYaw + dy * cosYaw;
    return {
      x: rotatedX,
      y: rotatedY * sinPitch + height * cosPitch,
      z: rotatedY * cosPitch - height * sinPitch + distance,
    };
  };

  const project = (world: Point, height = 0): Point => {
    const eye = toEye(world, height);
    return {
      x: centerX + (focal * eye.x) / eye.z,
      y: centerY - (focal * eye.y) / eye.z,
    };
  };

  const unprojectAt = (screen_: Point, height: number): Point | null => {
    const u = (screen_.x - centerX) / focal;
    const v = -(screen_.y - centerY) / focal;

    const denominator = sinPitch - v * cosPitch;
    if (denominator <= EPSILON) return null;

    const depth = (distance * sinPitch - height) / denominator;
    if (depth <= EPSILON) return null;

    const rotatedY = (v * depth - height * cosPitch) / sinPitch;
    const rotatedX = u * depth;

    return {
      x: camera.focusX + rotatedX * cosYaw + rotatedY * sinYaw,
      y: camera.focusY - rotatedX * sinYaw + rotatedY * cosYaw,
    };
  };

  return {
    project,
    depthAt: (world, height = 0) => toEye(world, height).z,
    scaleAt: (world, height = 0) => focal / toEye(world, height).z,
    unprojectAt,
    unprojectGround: (screen_) => unprojectAt(screen_, 0),
    horizonY: centerY - focal * (sinPitch / cosPitch),
  };
};

/**
 * Largest world-space error over a round trip through the projector.
 *
 * `project` then `unprojectAt` must be the identity. Cameras, hit-testing and
 * the grid all assume it, so it is asserted rather than believed.
 */
export const roundTripError = (
  projector: Projector,
  samples: readonly Point[],
  height = 0,
): number =>
  samples.reduce((worst, sample) => {
    const back = projector.unprojectAt(projector.project(sample, height), height);
    if (!back) return Number.POSITIVE_INFINITY;
    return Math.max(worst, Math.hypot(back.x - sample.x, back.y - sample.y));
  }, 0);
