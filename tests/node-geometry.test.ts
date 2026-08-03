import { describe, expect, it } from "vitest";

import {
  CONTROL_RADIUS,
  controlCentre,
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  meterInnerBounds,
  meterReadingAnchor,
  meterSegments,
  nameAnchor,
  NODE_FOOTPRINT,
  nodeBounds,
  nodeHitBounds,
  PORT_RADIUS,
  portAnchors,
  segmentCount,
  stackDepth,
  stepperLayout,
  TYPE_ICON_RADIUS,
  typeIconCentre,
  utilisationBarBounds,
  utilisationFillBounds,
} from "@/engine/node-geometry";

const AT = { x: 0, y: 0 };

const width = (rect: { minX: number; maxX: number }) => rect.maxX - rect.minX;

const componentWith = (inputs: number, outputs: number) =>
  ({
    ports: {
      in: Array.from({ length: inputs }, (_, index) => ({ key: `in${String(index)}` })),
      out: Array.from({ length: outputs }, (_, index) => ({ key: `out${String(index)}` })),
    },
  }) as Parameters<typeof portAnchors>[1];

/**
 * The face is a strip: one row of content and a gauge along the foot. It is 48
 * units tall, so the vertical slack that used to absorb a misplaced constant is
 * gone — everything on it has to be derived from the row or the gauge, and these
 * are what hold that.
 */
describe("the card", () => {
  it("aligns to the grid", () => {
    // 48 is the minor grid step, 24 a half of one. The height went to 72 when the
    // meter got tall enough to carry its own reading.
    expect(NODE_FOOTPRINT.width % 48).toBe(0);
    expect(NODE_FOOTPRINT.height % 24).toBe(0);
  });

  it("is a landscape card, not a square one", () => {
    // 192 × 72. Wider than tall because a chain of these reads left to right, and
    // because the meter wants length — it is the only channel carrying a magnitude.
    //
    // NOT smaller than the 168 × 96 card it replaced, which an earlier version of
    // this test claimed: 13,824 against 16,128 is a seventh less, and the label
    // band above pushes the total past it. The win was never area, it was that the
    // row is free for controls.
    expect(NODE_FOOTPRINT.width).toBeGreaterThan(NODE_FOOTPRINT.height);
    expect(NODE_FOOTPRINT.width * NODE_FOOTPRINT.height).toBeLessThan(168 * 96);
  });

  it("puts the label OUTSIDE, above the card", () => {
    // The whole reason the stepper could become permanent: the name no longer
    // competes with it for the row's width.
    const node = nodeBounds(AT);

    expect(nameAnchor(AT).y).toBeGreaterThan(node.maxY);
    expect(typeIconCentre(AT).y).toBeCloseTo(nameAnchor(AT).y, 9);
    expect(typeIconCentre(AT).x).toBeLessThan(nameAnchor(AT).x);
  });

  it("puts the stepper and the chevron on one row, inside", () => {
    const node = nodeBounds(AT);
    const stepper = stepperLayout(AT);

    expect(stepper.minus.maxY).toBeLessThan(node.maxY);
    expect(stepper.count.y).toBeCloseTo(controlCentre(AT).y, 9);
    expect(stepper.minus.maxX).toBeLessThan(stepper.count.x);
    expect(stepper.count.x).toBeLessThan(stepper.plus.minX);
    expect(stepper.plus.maxX).toBeLessThan(controlCentre(AT).x - CONTROL_RADIUS);
  });

  it("counts the label as part of the node for picking", () => {
    // Painter and picker deliberately disagree here, one-directionally: clicking a
    // node's name and having nothing happen would be a wart.
    expect(nodeHitBounds(AT).maxY).toBeGreaterThan(nameAnchor(AT).y);
    expect(nodeHitBounds(AT).maxY).toBeGreaterThan(nodeBounds(AT).maxY);
  });
});

describe("replicas, said three ways", () => {
  it("stacks one edge per replica beyond the first, capped", () => {
    expect(stackDepth(1)).toBe(0);
    expect(stackDepth(2)).toBe(1);
    expect(stackDepth(3)).toBe(2);
    // Capped rather than growing into a smear. The count beside it stays exact.
    expect(stackDepth(40)).toBe(stackDepth(4));
  });

  it("segments the meter, until the segments stop being legible", () => {
    // An undivided bar is already the right picture for one replica.
    expect(segmentCount(1)).toBe(0);
    expect(segmentCount(6)).toBe(6);
    // 192 units over 40 is under 5 each — a texture rather than a count.
    expect(segmentCount(40)).toBe(0);
  });

  it("puts the meter reading on the meter", () => {
    const track = utilisationBarBounds(AT);
    const reading = meterReadingAnchor(AT);

    expect(reading.y).toBeGreaterThan(track.minY);
    expect(reading.y).toBeLessThan(track.maxY);
  });
});

describe("the row", () => {
  it("clears the row of the meter", () => {
    expect(stepperLayout(AT).minus.minY).toBeGreaterThan(utilisationBarBounds(AT).maxY);
  });
});

describe("the control", () => {
  it("insets far enough to clear the failing badge", () => {
    // They share the far corner. The badge is drawn into the canvas and the
    // control is an HTML button on top of it, so nothing would stop them
    // overlapping — two different languages, one coordinate space.
    expect(controlCentre(AT).x + CONTROL_RADIUS).toBeLessThan(
      errorBadgeCentre(AT).x - ERROR_BADGE_RADIUS,
    );
  });

  it("sits wholly inside the face", () => {
    const node = nodeBounds(AT);
    expect(controlCentre(AT).y + CONTROL_RADIUS).toBeLessThan(node.maxY);
    expect(controlCentre(AT).x + CONTROL_RADIUS).toBeLessThan(node.maxX);
  });
});

describe("the meter", () => {
  it("runs edge to edge along the foot", () => {
    // Full-bleed is the point: every node's gauge starts and ends at the same
    // place, so two of them are directly comparable lengths.
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    expect(track.minY).toBe(node.minY);
    expect(track.maxY).toBeLessThan(node.minY + 24);
  });

  it("has a casing the fill stays inside of", () => {
    // The casing is what makes it an instrument rather than a quantity — it says
    // where full is while empty. Fill spilling onto it would read as a leak.
    const track = utilisationBarBounds(AT);
    const inner = meterInnerBounds(AT);

    expect(inner.minX).toBeGreaterThan(track.minX);
    expect(inner.maxX).toBeLessThan(track.maxX);
    expect(inner.minY).toBeGreaterThan(track.minY);
    expect(inner.maxY).toBeLessThan(track.maxY);
  });

  it("fills in proportion, inside the casing", () => {
    const inner = meterInnerBounds(AT);

    expect(width(utilisationFillBounds(AT, 0.5))).toBeCloseTo(width(inner) / 2, 6);
    expect(width(utilisationFillBounds(AT, 1))).toBeCloseTo(width(inner), 6);
  });

  it("is empty at zero, rather than a sliver", () => {
    expect(width(utilisationFillBounds(AT, 0))).toBe(0);
  });

  /**
   * The meter cannot show 320% — it runs out of card. Clamping keeps a saturated
   * node from drawing its fill off the far side of its own casing and across
   * whatever is behind it. `used / total` on the meter carries the real figure.
   */
  it("clamps past saturation instead of overflowing the casing", () => {
    const inner = meterInnerBounds(AT);
    const overloaded = utilisationFillBounds(AT, 3.2);

    expect(overloaded.maxX).toBeCloseTo(inner.maxX, 6);
    expect(width(overloaded)).toBeCloseTo(width(inner), 6);
  });

  it("divides into one cell per replica, inside the casing", () => {
    const inner = meterInnerBounds(AT);
    const cells = meterSegments(AT, 6);

    expect(cells).toHaveLength(6);
    expect(cells[0]?.minX).toBeCloseTo(inner.minX, 6);
    expect(cells[5]?.maxX).toBeCloseTo(inner.maxX, 6);

    // Gaps between them, not lines over them: a divider would have to contrast
    // with the dark track AND the bright fill, and nothing does both.
    expect(cells[1]?.minX ?? 0).toBeGreaterThan(cells[0]?.maxX ?? 0);
  });

  it("collapses to a single cell when they would be too fine to read", () => {
    // 192 units over 40 is under 5 each. One bar is the honest picture then.
    expect(meterSegments(AT, 40)).toHaveLength(1);
    expect(meterSegments(AT, 1)).toHaveLength(1);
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
    // The app-icon idiom: centred just inside the corner so the disc hangs over
    // it, which keeps it clear of the row without shortening anything.
    const node = nodeBounds(AT);
    const centre = errorBadgeCentre(AT);

    expect(centre.x).toBeLessThan(node.maxX);
    expect(centre.y).toBeLessThan(node.maxY);
    expect(centre.x + ERROR_BADGE_RADIUS).toBeGreaterThan(node.maxX);
    expect(centre.y + ERROR_BADGE_RADIUS).toBeGreaterThan(node.maxY);
  });

  it("tracks the node when it moves", () => {
    const moved = errorBadgeCentre({ x: 500, y: -200 });
    const origin = errorBadgeCentre(AT);

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});

describe("the ports", () => {
  /**
   * The radius came down from 11 with the strip, and this is why: 48 units tall
   * puts two ports on one edge 16 apart, so at the old radius their discs
   * overlapped each other and there was no telling which one a click meant.
   */
  it("keeps two discs on one edge from overlapping", () => {
    const inputs = portAnchors(AT, componentWith(2, 1)).filter((each) => each.side === "in");
    const gap = Math.abs((inputs[1]?.point.y ?? 0) - (inputs[0]?.point.y ?? 0));

    expect(gap).toBeGreaterThanOrEqual(PORT_RADIUS * 2);
  });

  it("puts inputs on the near edge and outputs on the far one", () => {
    const node = nodeBounds(AT);

    portAnchors(AT, componentWith(1, 1)).forEach((anchor) => {
      expect(anchor.point.x).toBe(anchor.side === "in" ? node.minX : node.maxX);
    });
  });

  it("spreads them inside the face rather than on its corners", () => {
    const node = nodeBounds(AT);

    portAnchors(AT, componentWith(3, 2)).forEach((anchor) => {
      expect(anchor.point.y).toBeGreaterThan(node.minY);
      expect(anchor.point.y).toBeLessThan(node.maxY);
    });
  });
});

describe("the type mark", () => {
  it("sits at the head of the row, with the name after it", () => {
    expect(nameAnchor(AT).x).toBeGreaterThan(typeIconCentre(AT).x + TYPE_ICON_RADIUS);
    expect(typeIconCentre(AT).x - TYPE_ICON_RADIUS).toBeGreaterThan(nodeBounds(AT).minX);
  });
});
