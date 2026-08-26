/**
 * Pinhole projection of a ground plane, viewed square on from directly above.
 *
 * Board data stays flat `(x, y)`. This module reinterprets that plane as z = 0
 * in a 3D world and projects it through a camera on the axis perpendicular to
 * it. `height` lifts a point off the plane, which under this camera is a change
 * in DEPTH rather than in position — a lifted node draws slightly larger and
 * nothing else.
 *
 * ── The pitched camera, and why it is gone ───────────────────
 *
 * Phase 0 chose a camera pitched 55° at the board, on the argument that the
 * vocabulary it wanted — extruded nodes, rim halos, depth fade — is *earned* by
 * a real vanishing point and reads as decoration without one. That was true and
 * the aesthetic was never built on it: three phases later the nodes were still
 * flat quads, the only thing using depth was the grid's fade, and every reading
 * of the board fought a projection that made two nodes at the same size draw
 * differently depending where they sat.
 *
 * Reversed deliberately rather than drifted away from. `ROADMAP.md` carries it
 * under "Reopened once, on the record", beside the Vite-to-Next move.
 *
 * The projection MATHS is kept rather than replaced with an affine transform.
 * It is proven, it has an exact closed-form inverse with a round-trip test, and
 * two of its inputs are now fixed instead of variable — which is a smaller and
 * more reversible change than deleting a working camera and writing another.
 * Pitch and yaw leave `Camera` entirely, because a field nobody can change is
 * state that misleads.
 */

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

/**
 * An axis-aligned rectangle on the ground plane.
 *
 * Here rather than in `node-geometry` because a rectangle is not a node's idea:
 * the camera fits one, the grid draws inside one, and edges and ports both read
 * them. It was three identical interfaces — `WorldRect`, `WorldBounds` and
 * `BoardRect` — before that was noticed.
 *
 * `ScreenRect` in `picking.ts` stays separate. Structurally the same and
 * deliberately not merged: the two are different spaces, and one name for both
 * would make mixing them read as ordinary.
 */
export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Camera {
  /** Ground point the camera orbits and looks at. */
  focusX: number;
  focusY: number;
  /** Screen pixels per world unit. Uniform, under a square-on camera. */
  zoom: number;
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
  /**
   * Null only when the plane is behind the camera, which needs a `height` past
   * the camera's own distance. Under the pitched camera this was also null for
   * anything above the vanishing line; square-on there is no vanishing line, so
   * every screen point maps to a ground point and the whole plane is reachable.
   */
  unprojectAt: (screen: Point, height: number) => Point | null;
  unprojectGround: (screen: Point) => Point | null;
}

export const DEFAULT_CAMERA: Camera = {
  focusX: 0,
  focusY: 0,
  zoom: 1,
};

/** Camera distance for a zoom level. */
const distanceForZoom = (zoom: number): number => FOCAL_LENGTH / zoom;

/**
 * Pitch is π/2 and yaw no longer exists, so the general pinhole reduces. At
 * π/2 the ground plane sits at uniform depth, so scale is constant across it
 * and the grid does not converge — which is what square-on means.
 * Written out reduced rather than left multiplying by `sin(π/2)` and
 * `cos(π/2)`: the second of those is 6.1e-17 rather than 0, which is not zero
 * and drifts every coordinate by a hair for no reason a reader could see.
 *
 * What survives the reduction is the part worth having — depth still varies
 * with `height`, so the inverse still has to be told which plane to land on,
 * and it is still exact.
 */
export const createProjector = (camera: Camera, screen: ScreenSize): Projector => {
  const focal = FOCAL_LENGTH;
  const distance = distanceForZoom(camera.zoom);
  const centerX = screen.width / 2;
  const centerY = screen.height / 2;

  /** Every point on a plane at `height` shares one depth. That IS square-on. */
  const depthAtHeight = (height: number) => distance - height;

  const project = (world: Point, height = 0): Point => {
    const depth = depthAtHeight(height);

    return {
      x: centerX + (focal * (world.x - camera.focusX)) / depth,
      y: centerY - (focal * (world.y - camera.focusY)) / depth,
    };
  };

  const unprojectAt = (screenPoint: Point, height: number): Point | null => {
    const depth = depthAtHeight(height);
    if (depth <= EPSILON) return null;

    return {
      x: camera.focusX + ((screenPoint.x - centerX) / focal) * depth,
      y: camera.focusY - ((screenPoint.y - centerY) / focal) * depth,
    };
  };

  return {
    project,
    depthAt: (_world, height = 0) => depthAtHeight(height),
    scaleAt: (_world, height = 0) => focal / depthAtHeight(height),
    unprojectAt,
    unprojectGround: (screenPoint) => unprojectAt(screenPoint, 0),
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
