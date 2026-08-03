import { describe, expect, it } from "vitest";

import {
  bodySlotAnchor,
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  headerBandBounds,
  nameAnchor,
  nodeBounds,
  PORT_RADIUS,
  portAnchors,
  replicaAnchor,
  STATUS_GLYPH_RADIUS,
  statusGlyphCentre,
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

  it("insets the status mark far enough to clear the failing badge", () => {
    // They share the far corner, and both are marks that mean "look here". The
    // badge is absent most of the time, which is exactly why this is a test —
    // the collision only appears on a node that is failing AND not healthy.
    expect(statusGlyphCentre(AT).x + STATUS_GLYPH_RADIUS).toBeLessThan(
      errorBadgeCentre(AT).x - ERROR_BADGE_RADIUS,
    );
    expect(statusGlyphCentre(AT).y).toBe(typeIconCentre(AT).y);
  });

  it("contains the status mark whole", () => {
    const band = headerBandBounds(AT);
    expect(statusGlyphCentre(AT).y - STATUS_GLYPH_RADIUS).toBeGreaterThan(band.minY);
    expect(statusGlyphCentre(AT).y + STATUS_GLYPH_RADIUS).toBeLessThan(band.maxY);
  });
});

describe("the utilisation gauge", () => {
  it("runs edge to edge along the foot", () => {
    // Full-bleed is the point of moving it there: every node's gauge starts and
    // ends at the same place, so two of them are directly comparable lengths.
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    expect(track.minY).toBe(node.minY);
    expect(track.maxY).toBeLessThan(node.minY + 12);
  });

  it("stays clear of the replica stepper", () => {
    const track = utilisationBarBounds(AT);

    [stepperBounds(AT, -1), stepperBounds(AT, 1)].forEach((stepper) => {
      expect(stepper.minY).toBeGreaterThan(track.maxY);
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

describe("the numbers row", () => {
  const SLOTS = ["left", "centre", "right"] as const;

  it("puts all three slots on one line", () => {
    const ys = SLOTS.map((slot) => bodySlotAnchor(AT, slot).y);
    ys.forEach((y) => {
      expect(y).toBeCloseTo(ys[0] as number, 9);
    });
  });

  it("orders them left, centre, right", () => {
    const xs = SLOTS.map((slot) => bodySlotAnchor(AT, slot).x);
    expect(xs[0]).toBeLessThan(xs[1] as number);
    expect(xs[1]).toBeLessThan(xs[2] as number);
  });

  it("leaves room for a line of text between the steppers and the gauge", () => {
    // Half of a 15-unit line. The anchor being between its neighbours is not
    // enough — the line straddles it, so the clearance has to hold for the
    // glyphs rather than for the point.
    const halfLine = 9;
    const y = bodySlotAnchor(AT, "centre").y;

    expect(y + halfLine).toBeLessThan(stepperBounds(AT, -1).minY);
    expect(y - halfLine).toBeGreaterThan(utilisationBarBounds(AT).maxY);
  });

  it("clears the port discs, which reach into this row", () => {
    // A two-port node puts a port at this height, and the corner slots are the
    // ones at risk — they are anchored to the very edges the ports sit on.
    const component = {
      ports: { in: [{ key: "a" }, { key: "b" }], out: [{ key: "c" }] },
    } as Parameters<typeof portAnchors>[1];

    const left = bodySlotAnchor(AT, "left").x;
    const right = bodySlotAnchor(AT, "right").x;

    portAnchors(AT, component).forEach((anchor) => {
      if (anchor.side === "in") expect(left).toBeGreaterThan(anchor.point.x + PORT_RADIUS);
      else expect(right).toBeLessThan(anchor.point.x - PORT_RADIUS);
    });
  });

  it("tracks the node when it moves", () => {
    const moved = bodySlotAnchor({ x: 500, y: -200 }, "centre");
    const origin = bodySlotAnchor(AT, "centre");

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});

describe("the replica count", () => {
  it("sits centred between the two plates, so revealing them moves nothing", () => {
    const minus = stepperBounds(AT, -1);
    const plus = stepperBounds(AT, 1);
    const count = replicaAnchor(AT);

    expect(count.x).toBeGreaterThan(minus.maxX);
    expect(count.x).toBeLessThan(plus.minX);
    expect(count.y).toBeCloseTo((minus.minY + minus.maxY) / 2, 9);
  });

  it("shares its band with the plates, directly under the header", () => {
    // Replicas are document state, so the count belongs on the document's side
    // of the rule — adjacent to the header rather than at the foot.
    expect(stepperBounds(AT, -1).maxY).toBeLessThan(headerBandBounds(AT).minY);
    expect(stepperBounds(AT, -1).maxY).toBeGreaterThan(headerBandBounds(AT).minY - 8);
  });

  it("insets the plates far enough to clear the port discs", () => {
    const component = {
      ports: { in: [{ key: "a" }], out: [{ key: "b" }] },
    } as Parameters<typeof portAnchors>[1];

    portAnchors(AT, component).forEach((anchor) => {
      const plate = stepperBounds(AT, anchor.side === "in" ? -1 : 1);
      if (anchor.side === "in") expect(plate.minX).toBeGreaterThan(anchor.point.x + PORT_RADIUS);
      else expect(plate.maxX).toBeLessThan(anchor.point.x - PORT_RADIUS);
    });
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
