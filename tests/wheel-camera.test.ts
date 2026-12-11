import { describe, expect, it } from "vitest";

import { getWheelZoomFactor } from "@/board/camera";
import { cameraAfterWheel } from "@/board/interaction/wheel-camera";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { WheelInput } from "@/board/interaction/wheel-camera";
import type { Camera } from "@/board/projection";

/**
 * The wheel, translated into a camera.
 *
 * `wheel-camera.ts` says of itself that it is "pure, so both branches are
 * answerable without a pointer or a DOM" — the reason it was pulled out of
 * `viewport-controls` in the first place. It had no test, so the claim was
 * unpaid; this is the payment.
 */

const SCREEN = { width: 800, height: 600 };
const CENTRE = { x: SCREEN.width / 2, y: SCREEN.height / 2 };

const afterWheel = (wheel: Partial<WheelInput>, camera: Camera = DEFAULT_CAMERA): Camera =>
  cameraAfterWheel(camera, createProjector(camera, SCREEN), SCREEN, {
    deltaX: 0,
    deltaY: 0,
    isZoom: false,
    at: CENTRE,
    ...wheel,
  });

describe("a plain wheel", () => {
  it("pans rather than zooming, which is the trackpad-first default", () => {
    const moved = afterWheel({ deltaY: 100 });

    expect(moved.zoom).toBe(DEFAULT_CAMERA.zoom);
    expect(moved.focusY).not.toBe(DEFAULT_CAMERA.focusY);
  });

  /**
   * The two axes move in OPPOSITE senses, which looks like a bug and is not:
   * screen y grows downward and world y grows away from the viewer, so a pan
   * that follows the gesture on screen has to subtract on one axis and add on
   * the other. Fixed because a refactor that "tidied" the signs to match would
   * invert vertical panning and read as correct.
   */
  it("follows the gesture on x and opposes it on y", () => {
    expect(afterWheel({ deltaX: 100 }).focusX).toBeCloseTo(100, 10);
    expect(afterWheel({ deltaY: 100 }).focusY).toBeCloseTo(-100, 10);
  });

  it("is symmetric, so an equal and opposite scroll lands back", () => {
    const down = afterWheel({ deltaY: 100 });
    const up = afterWheel({ deltaY: -100 });

    expect(down.focusY).toBeCloseTo(-up.focusY, 10);
  });

  it("pans one axis at a time", () => {
    const sideways = afterWheel({ deltaX: 120 });

    expect(sideways.focusX).not.toBe(DEFAULT_CAMERA.focusX);
    expect(sideways.focusY).toBe(DEFAULT_CAMERA.focusY);
  });

  /**
   * A wheel delta is screen pixels and a focus is world units, so the same
   * gesture has to cover less board when zoomed in. Without this the board
   * would fly past under the fingers at high zoom.
   */
  it("covers less board the further in you are zoomed", () => {
    const near = afterWheel({ deltaY: 100 }, { ...DEFAULT_CAMERA, zoom: 2 });
    const far = afterWheel({ deltaY: 100 }, { ...DEFAULT_CAMERA, zoom: 0.5 });

    expect(near.focusY).toBeCloseTo(-50, 10);
    expect(far.focusY).toBeCloseTo(-200, 10);
  });

  /**
   * Structural rather than a policy the module enforces: square-on the scale is
   * uniform, so any two screen points a delta apart unproject to the same world
   * delta and the anchor cannot matter. Asserted so that a future camera which
   * makes it matter again fails here rather than surprising somebody.
   */
  it("pans the same amount wherever the pointer is", () => {
    const atCentre = afterWheel({ deltaY: 100, at: CENTRE });
    const atCorner = afterWheel({ deltaY: 100, at: { x: 10, y: 10 } });

    expect(atCorner).toEqual(atCentre);
  });
});

describe("a zoom wheel", () => {
  it("zooms rather than panning", () => {
    const zoomed = afterWheel({ deltaY: -100, isZoom: true });

    expect(zoomed.zoom).toBeGreaterThan(DEFAULT_CAMERA.zoom);
  });

  it("scrolling up zooms in and down zooms out", () => {
    expect(afterWheel({ deltaY: -100, isZoom: true }).zoom).toBeGreaterThan(DEFAULT_CAMERA.zoom);
    expect(afterWheel({ deltaY: 100, isZoom: true }).zoom).toBeLessThan(DEFAULT_CAMERA.zoom);
  });

  /**
   * `getWheelZoomFactor` is exponential precisely so a round trip lands where it
   * started rather than drifting a few percent each time — the property its own
   * comment claims, asserted through the branch that uses it.
   */
  it("returns to the zoom it left after an equal and opposite scroll", () => {
    const out = afterWheel({ deltaY: 240, isZoom: true });
    const back = afterWheel({ deltaY: -240, isZoom: true }, out);

    expect(back.zoom).toBeCloseTo(DEFAULT_CAMERA.zoom, 10);
  });

  /** A zoom is anchored on the pointer, which is the whole difference from a pan. */
  it("holds the ground point under the pointer still", () => {
    const camera = DEFAULT_CAMERA;
    const pointer = { x: 200, y: 150 };
    const before = createProjector(camera, SCREEN).unprojectGround(pointer);

    const zoomed = afterWheel({ deltaY: -200, isZoom: true, at: pointer }, camera);
    const after = createProjector(zoomed, SCREEN).unprojectGround(pointer);

    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 6);
    expect(after?.y).toBeCloseTo(before?.y ?? Number.NaN, 6);
  });

  it("uses the same factor the camera module states", () => {
    const zoomed = afterWheel({ deltaY: -100, isZoom: true });

    expect(zoomed.zoom).toBeCloseTo(DEFAULT_CAMERA.zoom * getWheelZoomFactor(-100), 10);
  });
});
