import { describe, expect, it } from "vitest";

import {
  type Camera,
  createProjector,
  DEFAULT_CAMERA,
  roundTripError,
} from "@/render/projection";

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

describe("projection", () => {
  it("round-trips on the ground plane", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(roundTripError(projector, SAMPLES)).toBeLessThan(1e-6);
  });

  it("round-trips at elevation", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(roundTripError(projector, SAMPLES, 220)).toBeLessThan(1e-6);
  });

  it.each([
    ["yawed", { yaw: 0.7 }],
    ["shallow", { pitch: 0.4 }],
    ["top-down", { pitch: Math.PI / 2 }],
    ["zoomed in", { zoom: 3.5 }],
    ["zoomed out", { zoom: 0.2 }],
    ["off-centre focus", { focusX: -320, focusY: 940 }],
  ] as [string, Partial<Camera>][])("round-trips when %s", (_label, overrides) => {
    const projector = createProjector({ ...DEFAULT_CAMERA, ...overrides }, SCREEN);
    // Zooming in is a dolly, so at high zoom the camera sits close to the
    // focus and distant near-side samples fall behind it. Those genuinely do
    // not round-trip; the identity only claims to hold in front of the lens.
    const inFront = SAMPLES.filter((sample) => projector.depthAt(sample) > 0);
    expect(inFront.length).toBeGreaterThan(0);
    expect(roundTripError(projector, inFront)).toBeLessThan(1e-5);
  });

  it("refuses to unproject a point behind the camera", () => {
    const projector = createProjector({ ...DEFAULT_CAMERA, zoom: 3.5 }, SCREEN);
    const behind = { x: 0, y: -900 };
    expect(projector.depthAt(behind)).toBeLessThan(0);
    expect(roundTripError(projector, [behind])).toBe(Number.POSITIVE_INFINITY);
  });

  it("puts the focus point at the screen centre", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const centre = projector.project({ x: DEFAULT_CAMERA.focusX, y: DEFAULT_CAMERA.focusY });
    expect(centre.x).toBeCloseTo(SCREEN.width / 2, 9);
    expect(centre.y).toBeCloseTo(SCREEN.height / 2, 9);
  });

  it("renders one world unit as one pixel at the focus", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(projector.scaleAt({ x: 0, y: 0 })).toBeCloseTo(1, 9);
  });

  it("converges — farther ground is compressed and dimmer per pixel", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    const near = projector.scaleAt({ x: 0, y: -800 });
    const far = projector.scaleAt({ x: 0, y: 800 });
    expect(near).toBeGreaterThan(far);
  });

  it("has no ground intersection above the horizon", () => {
    const projector = createProjector(DEFAULT_CAMERA, SCREEN);
    expect(projector.unprojectGround({ x: 640, y: projector.horizonY - 1 })).toBeNull();
    expect(projector.unprojectGround({ x: 640, y: projector.horizonY + 40 })).not.toBeNull();
  });

  it("pins the horizon across zoom, because zoom is a dolly", () => {
    // Widening the lens would move the vanishing line and make the board
    // appear to fold. Moving the camera instead leaves it exactly where it is.
    const horizons = [0.25, 1, 4].map(
      (zoom) => createProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN).horizonY,
    );
    horizons.forEach((horizon) => expect(horizon).toBeCloseTo(horizons[0] as number, 9));
  });

  it("reports zoom as the scale at the focus, at every zoom level", () => {
    [0.25, 1, 4].forEach((zoom) => {
      const projector = createProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);
      expect(projector.scaleAt({ x: 0, y: 0 })).toBeCloseTo(zoom, 9);
    });
  });

  it("clamps pitch rather than dividing by zero at the degenerate edge", () => {
    const projector = createProjector({ ...DEFAULT_CAMERA, pitch: 0 }, SCREEN);
    expect(Number.isFinite(projector.horizonY)).toBe(true);
    expect(roundTripError(projector, SAMPLES)).toBeLessThan(1e-4);
  });
});
