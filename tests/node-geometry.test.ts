import { describe, expect, it } from "vitest";

import {
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  headerBandBounds,
  nameAnchor,
  nodeBounds,
  readoutAnchor,
  replicaAnchor,
  stepperBounds,
  TYPE_ICON_RADIUS,
  typeIconCentre,
  utilisationBarBounds,
  utilisationFillBounds,
} from "@/engine/node-geometry";

const AT = { x: 0, y: 0 };

const width = (rect: { minX: number; maxX: number }) => rect.maxX - rect.minX;

/**
 * The face is 96 world units holding four rows, and the slack between them is
 * single digits. That is why these are tests rather than a diagram: nudging one
 * constant does not make the next row look slightly off, it makes it overlap —
 * and the row it overlaps carries the numbers the whole tool is for.
 */
describe("the header band", () => {
  it("spans the full width of the far edge", () => {
    // Full width is what makes it a band rather than a floating strip; it meets
    // the node's own outline on three sides.
    const node = nodeBounds(AT);
    const band = headerBandBounds(AT);

    expect(band.minX).toBe(node.minX);
    expect(band.maxX).toBe(node.maxX);
    expect(band.maxY).toBe(node.maxY);
    expect(band.minY).toBeGreaterThan(node.minY);
  });

  it("contains the type mark whole", () => {
    const band = headerBandBounds(AT);
    const icon = typeIconCentre(AT);

    expect(icon.y - TYPE_ICON_RADIUS).toBeGreaterThan(band.minY);
    expect(icon.y + TYPE_ICON_RADIUS).toBeLessThan(band.maxY);
    expect(icon.x - TYPE_ICON_RADIUS).toBeGreaterThan(band.minX);
  });

  it("starts the name where the mark ends", () => {
    expect(nameAnchor(AT).x).toBeGreaterThan(typeIconCentre(AT).x + TYPE_ICON_RADIUS);
    // One row: a mark on its own centre line, not floating above or below it.
    expect(nameAnchor(AT).y).toBe(typeIconCentre(AT).y);
  });

  it("insets the replica count far enough to clear the failing badge", () => {
    // They share the far corner. The badge is absent most of the time, which is
    // exactly why this is a test — the collision only appears on a failing node.
    expect(replicaAnchor(AT).x).toBeLessThan(errorBadgeCentre(AT).x - ERROR_BADGE_RADIUS);
    expect(replicaAnchor(AT).y).toBe(typeIconCentre(AT).y);
  });
});

describe("the utilisation bar", () => {
  it("sits inside the node, below the header band", () => {
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBeGreaterThan(node.minX);
    expect(track.maxX).toBeLessThan(node.maxX);
    expect(track.maxY).toBeLessThan(headerBandBounds(AT).minY);
    expect(track.minY).toBeGreaterThan(node.minY);
  });

  it("stays clear of the replica stepper", () => {
    // They are one row closer than they used to be, since the band took the far
    // edge. Still disjoint: the stepper is what you click and the bar is what
    // you read while clicking it, so overlap would put the pointer on the answer.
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

describe("the state readout", () => {
  it("takes the midpoint of what the bar and the steppers leave", () => {
    const gapAbove = utilisationBarBounds(AT).minY - readoutAnchor(AT).y;
    const gapBelow = readoutAnchor(AT).y - stepperBounds(AT, -1).maxY;

    expect(gapAbove).toBeCloseTo(gapBelow, 9);
  });

  it("leaves room for a line of text on both sides", () => {
    // Half of a 16-unit line, which is what `drawLabels` sets. The anchor being
    // between its neighbours is not enough — a centred line straddles it, so the
    // clearance has to hold for the glyphs rather than for the point.
    const halfLine = 9;
    expect(readoutAnchor(AT).y + halfLine).toBeLessThan(utilisationBarBounds(AT).minY);
    expect(readoutAnchor(AT).y - halfLine).toBeGreaterThan(stepperBounds(AT, -1).maxY);
  });

  it("tracks the node when it moves", () => {
    const moved = readoutAnchor({ x: 500, y: -200 });
    const origin = readoutAnchor(AT);

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});

describe("the failing badge", () => {
  it("pins to the far corner and overhangs it", () => {
    // The app-icon idiom: centred just inside the corner so the disc hangs
    // over it. That corner is the header band's now, and the overhang is what
    // lets the badge share it with the replica count rather than displace it.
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
