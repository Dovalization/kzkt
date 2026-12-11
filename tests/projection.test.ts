import { describe, expect, it } from "vitest";

import {
  type Camera,
  createProjector,
  DEFAULT_CAMERA,
  getRoundTripError,
} from "@/board/projection";

const SCREEN = { width: 1280, height: 800 };

const SAMPLES = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: -400, y: 0 },
  { x: 0, y: 900 },
  { x: 0, y: -900 },
  { x: 750, y: 1300 },
  { x: -1100, y: -600 },
];

/**
 * The camera is square on to the board and cannot be turned.
 *
 * These replaced a suite that asserted the opposite of several of them — that
 * the grid converged, that a horizon existed, that it stayed fixed across zoom
 * because zoom is a dolly. Those were true of the pitched camera and are not
 * facts this projection has any more. Kept as a rewrite rather than as edits,
 * because "farther ground is compressed" flipping to "every point scales alike"
 * is a different claim, not a tightened one.
 */
describe("projection", () => {
  it("round-trips on the ground plane", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(getRoundTripError(projector, SAMPLES)).toBeLessThan(1e-6);
  });

  it("round-trips at elevation", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(getRoundTripError(projector, SAMPLES, 220)).toBeLessThan(1e-6);
  });

  it.each([
    ["zoomed in", { zoom: 3.5 }],
    ["zoomed out", { zoom: 0.2 }],
    ["off-centre focus", { focusX: -320, focusY: 940 }],
  ] as [string, Partial<Camera>][])("round-trips when %s", (_label, overrides) => {
    const projector = createProjector({ ...DEFAULT_CAMERA, ...overrides }, SCREEN);
    expect(getRoundTripError(projector, SAMPLES)).toBeLessThan(1e-6);
  });

  it("puts the focus point at the screen centre", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const centre = projector.project({ x: DEFAULT_CAMERA.focusX, y: DEFAULT_CAMERA.focusY });
    expect(centre.x).toBeCloseTo(SCREEN.width / 2, 9);
    expect(centre.y).toBeCloseTo(SCREEN.height / 2, 9);
  });

  it("renders one world unit as one pixel at zoom 1", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(projector.getScaleAt({ x: 0, y: 0 })).toBeCloseTo(1, 9);
  });

  it("scales every ground point alike — the board does not converge", () => {
    // The property the whole change is for. Under the pitched camera the far
    // sample drew smaller than the near one, so two identical nodes rendered at
    // two sizes depending where they sat.
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const scales = SAMPLES.map((sample) => projector.getScaleAt(sample));

    scales.forEach((scale) => {
      expect(scale).toBeCloseTo(scales[0] as number, 12);
    });
  });

  it("keeps world distance proportional to screen distance", () => {
    // The same claim from the other side, and the one a user actually cares
    // about: two nodes 400 units apart look 400 units apart wherever they are.
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const span = (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const a = projector.project(from);
      const b = projector.project(to);
      return Math.hypot(b.x - a.x, b.y - a.y);
    };

    expect(span({ x: 0, y: -900 }, { x: 400, y: -900 })).toBeCloseTo(
      span({ x: 0, y: 900 }, { x: 400, y: 900 }),
      9,
    );
  });

  it("reaches every screen point, because there is no vanishing line", () => {
    // The pitched camera returned null above the horizon and `picking` had to
    // clamp a marquee to just below it. Nothing on screen is unreachable now.
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);

    [-4000, 0, SCREEN.height / 2, SCREEN.height + 4000].forEach((y) => {
      expect(projector.unproject({ x: 640, y })).not.toBeNull();
    });
  });

  it("reports zoom as the scale, at every zoom level", () => {
    [0.25, 1, 4].forEach((zoom) => {
      const projector = createProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);
      expect(projector.getScaleAt({ x: 0, y: 0 })).toBeCloseTo(zoom, 9);
    });
  });

  it("draws a raised point larger, which is the only thing height still does", () => {
    // Square-on, elevation cannot shift a point sideways — it can only bring it
    // nearer the lens. So `height` survives as a scale change and nothing else,
    // which is why extruded faces are not expressible under this camera.
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const onGround = projector.project({ x: 300, y: 300 });
    const raised = projector.project({ x: 300, y: 300 }, 200);

    expect(projector.getScaleAt({ x: 0, y: 0 }, 200)).toBeGreaterThan(
      projector.getScaleAt({ x: 0, y: 0 }),
    );
    // Farther from centre, on the ray through it — not displaced along it.
    expect(Math.abs(raised.x - SCREEN.width / 2)).toBeGreaterThan(
      Math.abs(onGround.x - SCREEN.width / 2),
    );
  });

  it("refuses to unproject onto a plane behind the camera", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    // The camera sits `FOCAL_LENGTH / zoom` above the board; a plane past that
    // is behind the lens and has no intersection.
    expect(projector.unprojectAt({ x: 640, y: 400 }, 5000)).toBeNull();
  });
});
