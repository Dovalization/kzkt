import { describe, expect, it } from "vitest";

import {
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  nodeBounds,
  stepperBounds,
  utilisationBarBounds,
  utilisationFillBounds,
} from "@/engine/node-geometry";

const AT = { x: 0, y: 0 };

const width = (rect: { minX: number; maxX: number }) => rect.maxX - rect.minX;

describe("the utilisation bar", () => {
  it("sits inside the node, on the far edge", () => {
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBeGreaterThan(node.minX);
    expect(track.maxX).toBeLessThan(node.maxX);
    expect(track.maxY).toBeLessThan(node.maxY);
    expect(track.minY).toBeGreaterThan(node.minY);
  });

  it("stays clear of the replica stepper", () => {
    // Opposite edges by design — the stepper is what you click, the bar is what
    // you read while clicking it. Overlap would put the pointer on the answer.
    const track = utilisationBarBounds(AT);
    const steppers = [stepperBounds(AT, -1), stepperBounds(AT, 1)];

    steppers.forEach((stepper) => {
      expect(stepper.maxY).toBeLessThan(track.minY);
    });
  });

  it("fills in proportion", () => {
    const track = utilisationBarBounds(AT);

    expect(width(utilisationFillBounds(AT, 0.5))).toBeCloseTo(width(track) / 2, 6);
    expect(width(utilisationFillBounds(AT, 1))).toBeCloseTo(width(track), 6);
  });

  it("is empty at zero, rather than a sliver", () => {
    expect(width(utilisationFillBounds(AT, 0))).toBe(0);
  });

  /**
   * The bar cannot show 320% — it runs out of node. Clamping is what keeps a
   * saturated node from drawing its fill off the far side of its own face and
   * across whatever is behind it.
   */
  it("clamps past saturation instead of overflowing the track", () => {
    const track = utilisationBarBounds(AT);
    const overloaded = utilisationFillBounds(AT, 3.2);

    expect(overloaded.maxX).toBeCloseTo(track.maxX, 6);
    expect(width(overloaded)).toBeCloseTo(width(track), 6);
  });

  it("clamps a negative utilisation to empty", () => {
    expect(width(utilisationFillBounds(AT, -1))).toBe(0);
  });

  it("tracks the node when it moves", () => {
    const moved = utilisationBarBounds({ x: 500, y: -200 });
    const origin = utilisationBarBounds(AT);

    expect(moved.minX - origin.minX).toBeCloseTo(500, 6);
    expect(moved.minY - origin.minY).toBeCloseTo(-200, 6);
  });
});

describe("the failing badge", () => {
  it("pins to the far corner and overhangs it", () => {
    // The app-icon idiom: centred just inside the corner so the disc hangs
    // over it. Inset far enough to sit wholly within the face, it would have
    // collided with the utilisation bar, which runs to `maxX - 9`.
    const node = nodeBounds(AT);
    const centre = errorBadgeCentre(AT);

    expect(centre.x).toBeLessThan(node.maxX);
    expect(centre.y).toBeLessThan(node.maxY);
    expect(centre.x + ERROR_BADGE_RADIUS).toBeGreaterThan(node.maxX);
    expect(centre.y + ERROR_BADGE_RADIUS).toBeGreaterThan(node.maxY);
  });

  it("clears the replica steppers entirely", () => {
    // Opposite corners: the steppers are on the near edge and this is on the
    // far one. A mark overlapping a hit target would be clicked by accident.
    const centre = errorBadgeCentre(AT);

    [stepperBounds(AT, -1), stepperBounds(AT, 1)].forEach((stepper) => {
      expect(stepper.maxY).toBeLessThan(centre.y - ERROR_BADGE_RADIUS);
    });
  });

  it("tracks the node when it moves", () => {
    const moved = errorBadgeCentre({ x: 500, y: -200 });
    const origin = errorBadgeCentre(AT);

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});
