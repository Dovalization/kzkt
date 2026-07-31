import { describe, expect, it } from "vitest";

import {
  clampZoom,
  fitCamera,
  panCamera,
  PITCH_RANGE,
  rotateCamera,
  tiltCamera,
  wheelZoomFactor,
  ZOOM_RANGE,
  zoomCamera,
} from "@/engine/camera";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/engine/projection";

const SCREEN = { width: 1200, height: 800 };

const projectorFor = (camera: Camera) => createProjector(camera, SCREEN);

/** How far the ground point under a screen pixel moved. Zero is the goal. */
const groundDrift = (before: Camera, after: Camera, screenPoint: { x: number; y: number }) => {
  const from = projectorFor(before).unprojectGround(screenPoint);
  const to = projectorFor(after).unprojectGround(screenPoint);
  if (!from || !to) throw new Error("both samples should be below the horizon");
  return Math.hypot(from.x - to.x, from.y - to.y);
};

describe("panCamera", () => {
  it("keeps the grabbed ground point under the cursor", () => {
    // The property the whole module exists for. A pan written as a scaled
    // screen delta passes near the centre and fails badly near the horizon,
    // so the sample points matter more than the assertion.
    const grabbed = { x: 300, y: 620 };
    const released = { x: 780, y: 430 };

    const panned = panCamera(DEFAULT_CAMERA, projectorFor(DEFAULT_CAMERA), grabbed, released);

    const before = projectorFor(DEFAULT_CAMERA).unprojectGround(grabbed);
    const after = projectorFor(panned).unprojectGround(released);
    if (!before || !after) throw new Error("both samples should be below the horizon");

    expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1e-6);
  });

  it("holds at every pitch, including nearly edge-on", () => {
    const grabbed = { x: 420, y: 700 };
    const released = { x: 640, y: 560 };

    [0.25, 0.6, 1.0, Math.PI / 2 - 0.05].forEach((pitch) => {
      const camera = { ...DEFAULT_CAMERA, pitch };
      const panned = panCamera(camera, projectorFor(camera), grabbed, released);

      const before = projectorFor(camera).unprojectGround(grabbed);
      const after = projectorFor(panned).unprojectGround(released);
      if (!before || !after) throw new Error(`no ground point at pitch ${pitch}`);

      expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1e-6);
    });
  });

  it("does nothing when the gesture reaches above the horizon", () => {
    const projector = projectorFor(DEFAULT_CAMERA);
    const aboveHorizon = { x: 600, y: projector.horizonY - 40 };

    expect(panCamera(DEFAULT_CAMERA, projector, { x: 600, y: 700 }, aboveHorizon)).toEqual(
      DEFAULT_CAMERA,
    );
  });
});

describe("zoomCamera", () => {
  it("leaves the ground under the cursor where it was", () => {
    const cursor = { x: 340, y: 660 };
    const zoomed = zoomCamera(DEFAULT_CAMERA, SCREEN, cursor, 1.6);

    expect(zoomed.zoom).toBeGreaterThan(DEFAULT_CAMERA.zoom);
    expect(groundDrift(DEFAULT_CAMERA, zoomed, cursor)).toBeLessThan(1e-6);
  });

  it("anchors at the cursor rather than the centre", () => {
    // Guards the version that looks right on a centred test and walks your work
    // off screen in use: a centre-anchored zoom leaves the centre fixed and
    // moves everything else.
    const offCentre = { x: 200, y: 700 };
    const zoomed = zoomCamera(DEFAULT_CAMERA, SCREEN, offCentre, 2);

    expect(groundDrift(DEFAULT_CAMERA, zoomed, offCentre)).toBeLessThan(1e-6);
    expect(groundDrift(DEFAULT_CAMERA, zoomed, { x: 600, y: 400 })).toBeGreaterThan(1);
  });

  it("stops at the zoom limits instead of running away", () => {
    const zoomedOut = zoomCamera(DEFAULT_CAMERA, SCREEN, { x: 600, y: 700 }, 0.001);
    const zoomedIn = zoomCamera(DEFAULT_CAMERA, SCREEN, { x: 600, y: 700 }, 1000);

    expect(zoomedOut.zoom).toBe(ZOOM_RANGE.min);
    expect(zoomedIn.zoom).toBe(ZOOM_RANGE.max);
  });

  it("returns the same camera when already at the limit", () => {
    const atMax = { ...DEFAULT_CAMERA, zoom: ZOOM_RANGE.max };
    expect(zoomCamera(atMax, SCREEN, { x: 600, y: 700 }, 2)).toBe(atMax);
  });
});

describe("wheelZoomFactor", () => {
  it("is exactly reversible, so a scroll round trip returns to the same zoom", () => {
    // The reason for the exponential. With `1 ± k·delta` the two factors
    // multiply to `1 − k²delta²`, so every scroll down and back up loses a
    // little zoom, and a minute of fidgeting drifts visibly.
    const inward = wheelZoomFactor(-120);
    const outward = wheelZoomFactor(120);

    expect(inward * outward).toBeCloseTo(1, 12);
  });

  it("is linear in scroll distance, not in zoom", () => {
    expect(wheelZoomFactor(-100) * wheelZoomFactor(-100)).toBeCloseTo(wheelZoomFactor(-200), 12);
  });

  it("zooms in when scrolling up", () => {
    expect(wheelZoomFactor(-120)).toBeGreaterThan(1);
    expect(wheelZoomFactor(120)).toBeLessThan(1);
  });
});

describe("tiltCamera", () => {
  it("stops short of a plan view, where the perspective would be gone", () => {
    expect(tiltCamera(DEFAULT_CAMERA, 10).pitch).toBe(PITCH_RANGE.max);
    expect(tiltCamera(DEFAULT_CAMERA, -10).pitch).toBe(PITCH_RANGE.min);
  });

  it("leaves the focus and zoom alone", () => {
    const tilted = tiltCamera(DEFAULT_CAMERA, 0.2);

    expect(tilted.focusX).toBe(DEFAULT_CAMERA.focusX);
    expect(tilted.zoom).toBe(DEFAULT_CAMERA.zoom);
  });
});

describe("rotateCamera", () => {
  it("wraps rather than accumulating without bound", () => {
    const spun = Array.from({ length: 50 }, () => 0).reduce(
      (camera) => rotateCamera(camera, 0.5),
      DEFAULT_CAMERA,
    );

    expect(Math.abs(spun.yaw)).toBeLessThanOrEqual(Math.PI);
  });

  it("stays equivalent to the unwrapped angle", () => {
    const spun = rotateCamera(DEFAULT_CAMERA, Math.PI * 2 + 0.3);
    expect(spun.yaw).toBeCloseTo(0.3, 12);
  });
});

describe("fitCamera", () => {
  const bounds = { minX: -400, maxX: 400, minY: -200, maxY: 600 };

  it("seats content below the middle rather than dead centre", () => {
    // Deliberate: a centred fit puts the content in the middle of an empty
    // frame, where a receding grid above it reads as depth.
    const fitted = fitCamera(DEFAULT_CAMERA, bounds, SCREEN);
    const centreY = (bounds.minY + bounds.maxY) / 2;

    expect(fitted.focusX).toBe(0);
    expect(fitted.focusY).toBeLessThan(centreY);
  });

  it("keeps the zoom inside the allowed range", () => {
    const tiny = fitCamera(DEFAULT_CAMERA, { minX: 0, maxX: 1, minY: 0, maxY: 1 }, SCREEN);
    const huge = fitCamera(
      DEFAULT_CAMERA,
      { minX: -1e6, maxX: 1e6, minY: -1e6, maxY: 1e6 },
      SCREEN,
    );

    expect(tiny.zoom).toBe(clampZoom(tiny.zoom));
    expect(huge.zoom).toBe(ZOOM_RANGE.min);
  });
});
