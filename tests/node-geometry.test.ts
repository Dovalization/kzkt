import { describe, expect, it } from "vitest";

import {
  errorBarBounds,
  errorFillBounds,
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

describe("the error bar", () => {
  it("sits inside the node, past the utilisation track", () => {
    // Outward toward the far edge, in the inset. Inward is where the caption
    // goes, and a meter over two lines of text is worse than one beside its
    // pair.
    const node = nodeBounds(AT);
    const utilisation = utilisationBarBounds(AT);
    const errors = errorBarBounds(AT);

    expect(errors.minY).toBeGreaterThan(utilisation.maxY);
    expect(errors.maxY).toBeLessThan(node.maxY);
  });

  it("shares the utilisation track's span, so the two read as a pair", () => {
    expect(errorBarBounds(AT).minX).toBeCloseTo(utilisationBarBounds(AT).minX, 6);
    expect(errorBarBounds(AT).maxX).toBeCloseTo(utilisationBarBounds(AT).maxX, 6);
  });

  it("stays clear of the replica stepper", () => {
    [stepperBounds(AT, -1), stepperBounds(AT, 1)].forEach((stepper) => {
      expect(stepper.maxY).toBeLessThan(errorBarBounds(AT).minY);
    });
  });

  it("fills in proportion, and a total failure fills it", () => {
    const track = errorBarBounds(AT);

    expect(width(errorFillBounds(AT, 0.5))).toBeCloseTo(width(track) / 2, 6);
    expect(width(errorFillBounds(AT, 1))).toBeCloseTo(width(track), 6);
  });

  it("cannot exceed its track, unlike utilisation", () => {
    // A rate is a fraction of the requests that arrived, so there is no
    // equivalent of a node at 320%. Clamped anyway rather than trusted.
    const track = errorBarBounds(AT);

    expect(width(errorFillBounds(AT, 2))).toBeCloseTo(width(track), 6);
    expect(width(errorFillBounds(AT, -1))).toBe(0);
  });

  it("tracks the node when it moves", () => {
    const moved = errorBarBounds({ x: 500, y: -200 });
    const origin = errorBarBounds(AT);

    expect(moved.minX - origin.minX).toBeCloseTo(500, 6);
    expect(moved.minY - origin.minY).toBeCloseTo(-200, 6);
  });
});
