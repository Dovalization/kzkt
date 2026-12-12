import { describe, expect, it } from "vitest";

import {
  clampZoom,
  fitCamera,
  getWheelZoomFactor,
  moveFocusTo,
  panCamera,
  ZOOM_RANGE,
  zoomCamera,
} from "@/board/camera";
import { buildProjector, type Camera, DEFAULT_CAMERA } from "@/board/projection";

const SCREEN = { width: 1200, height: 800 };

const projectorFor = (camera: Camera) => buildProjector(camera, SCREEN);

/** How far the ground point under a screen pixel moved. Zero is the goal. */
const groundDrift = (before: Camera, after: Camera, screenPoint: { x: number; y: number }) => {
  const from = projectorFor(before).unproject(screenPoint);
  const to = projectorFor(after).unproject(screenPoint);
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

    const before = projectorFor(DEFAULT_CAMERA).unproject(grabbed);
    const after = projectorFor(panned).unproject(released);
    if (!before || !after) throw new Error("both samples should be below the horizon");

    expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1e-6);
  });

  it("holds at every zoom", () => {
    // Was "holds at every pitch, including nearly edge-on", which was the hard
    // case: a pan written as a scaled screen delta passed near the centre and
    // failed near the horizon. Square-on there is no near-the-horizon, so zoom
    // is the only axis left that can break it.
    const grabbed = { x: 420, y: 700 };
    const released = { x: 640, y: 560 };

    [0.25, 1, 2.5, 4].forEach((zoom) => {
      const camera = { ...DEFAULT_CAMERA, zoom };
      const panned = panCamera(camera, projectorFor(camera), grabbed, released);

      const before = projectorFor(camera).unproject(grabbed);
      const after = projectorFor(panned).unproject(released);
      if (!before || !after) throw new Error(`no ground point at zoom ${zoom.toString()}`);

      expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1e-6);
    });
  });

  it("pans anywhere on screen, because nothing is above a horizon", () => {
    // The gesture this replaces asserted the opposite — that a drag reaching
    // above the vanishing line was refused. There is no vanishing line.
    const projector = projectorFor(DEFAULT_CAMERA);
    const wayUp = { x: 600, y: -4000 };

    expect(panCamera(DEFAULT_CAMERA, projector, { x: 600, y: 700 }, wayUp)).not.toEqual(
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

describe("getWheelZoomFactor", () => {
  it("is exactly reversible, so a scroll round trip returns to the same zoom", () => {
    // The reason for the exponential. With `1 ± k·delta` the two factors
    // multiply to `1 − k²delta²`, so every scroll down and back up loses a
    // little zoom, and a minute of fidgeting drifts visibly.
    const inward = getWheelZoomFactor(-120);
    const outward = getWheelZoomFactor(120);

    expect(inward * outward).toBeCloseTo(1, 12);
  });

  it("is linear in scroll distance, not in zoom", () => {
    expect(getWheelZoomFactor(-100) * getWheelZoomFactor(-100)).toBeCloseTo(
      getWheelZoomFactor(-200),
      12,
    );
  });

  it("zooms in when scrolling up", () => {
    expect(getWheelZoomFactor(-120)).toBeGreaterThan(1);
    expect(getWheelZoomFactor(120)).toBeLessThan(1);
  });
});

describe("fitCamera", () => {
  const bounds = { minX: -400, maxX: 400, minY: -200, maxY: 600 };

  it("centres the content", () => {
    // Was "seats content below the middle", which existed so a receding grid
    // filled the frame above it. Square-on there is nothing receding, and the
    // offset would just be a design that looks misaligned.
    const fitted = fitCamera(DEFAULT_CAMERA, bounds, SCREEN);

    expect(fitted.focusX).toBe((bounds.minX + bounds.maxX) / 2);
    expect(fitted.focusY).toBe((bounds.minY + bounds.maxY) / 2);
  });

  it("actually fits the content it is framing", () => {
    // The property, rather than the constant. `fitCamera` had no callers for
    // three phases and its margin was a leftover from the pitched camera that
    // halved the zoom — which passed every test here, because none of them
    // asked the only question the function exists to answer.
    const wide = { minX: -482, maxX: 482, minY: -69, maxY: 69 };
    const fitted = fitCamera(DEFAULT_CAMERA, wide, SCREEN);
    const projector = projectorFor(fitted);

    const topLeft = projector.project({ x: wide.minX, y: wide.minY });
    const bottomRight = projector.project({ x: wide.maxX, y: wide.maxY });

    expect(topLeft.x).toBeGreaterThanOrEqual(0);
    expect(topLeft.y).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(SCREEN.width);
    expect(bottomRight.y).toBeLessThanOrEqual(SCREEN.height);
  });

  it("does not give away more room than it has to", () => {
    // The other half. A fit that satisfies the test above by zooming to the
    // minimum would be useless, and is exactly what the old margin did.
    const wide = { minX: -482, maxX: 482, minY: -69, maxY: 69 };
    const fitted = fitCamera(DEFAULT_CAMERA, wide, SCREEN);

    expect(fitted.zoom).toBeGreaterThan((SCREEN.width / (wide.maxX - wide.minX)) * 0.8);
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

describe("moveFocusTo", () => {
  const camera: Camera = { focusX: 120, focusY: -40, zoom: 0.8 };

  it("shows the old focus at the screen point it was given", () => {
    const target = { x: 600, y: 330 };
    const moved = moveFocusTo(camera, SCREEN, target);
    const shown = projectorFor(moved).project({ x: camera.focusX, y: camera.focusY });

    expect(shown.x).toBeCloseTo(target.x, 9);
    expect(shown.y).toBeCloseTo(target.y, 9);
    expect(moved.zoom).toBe(camera.zoom);
  });

  it("leaves the camera where it was for the centre of the screen", () => {
    const moved = moveFocusTo(camera, SCREEN, { x: SCREEN.width / 2, y: SCREEN.height / 2 });

    expect(moved.focusX).toBeCloseTo(camera.focusX, 9);
    expect(moved.focusY).toBeCloseTo(camera.focusY, 9);
  });
});
