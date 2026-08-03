import { describe, expect, it } from "vitest";

import {
  CONTROL_RADIUS,
  controlCentre,
  ERROR_BADGE_RADIUS,
  errorBadgeCentre,
  nameAnchor,
  nameWidthBudget,
  NODE_FOOTPRINT,
  nodeBounds,
  PORT_RADIUS,
  portAnchors,
  replicaAnchor,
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
describe("the strip", () => {
  it("is a whole number of grid cells", () => {
    // 48 is the minor grid step. A footprint that is a whole number of cells is
    // what keeps a node's edges aligned with the lines behind it.
    expect(NODE_FOOTPRINT.width % 48).toBe(0);
    expect(NODE_FOOTPRINT.height % 48).toBe(0);
  });

  it("takes less than half the area of the card it replaced", () => {
    // The whole argument for moving the figures off the face: twice as many nodes
    // on a screen, so a design reads as a system rather than a row of dashboards.
    expect(NODE_FOOTPRINT.width * NODE_FOOTPRINT.height).toBeLessThan(168 * 96 * 0.6);
  });

  it("puts everything in the row on one line", () => {
    const ys = [typeIconCentre(AT).y, nameAnchor(AT).y, replicaAnchor(AT).y, controlCentre(AT).y];

    ys.forEach((y) => {
      expect(y).toBeCloseTo(ys[0] as number, 9);
    });
  });

  it("orders the row identity, then scale, then state", () => {
    expect(typeIconCentre(AT).x).toBeLessThan(nameAnchor(AT).x);
    expect(nameAnchor(AT).x).toBeLessThan(replicaAnchor(AT).x);
    expect(replicaAnchor(AT).x).toBeLessThan(controlCentre(AT).x);
  });

  it("clears the row of the gauge", () => {
    // 48 units, and the row is 15px text. The one place a constant could collide.
    expect(nameAnchor(AT).y - 9).toBeGreaterThan(utilisationBarBounds(AT).maxY);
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

describe("the name budget", () => {
  it("stops short of the replica count", () => {
    // Names are user-authored. Without a budget they overflowed silently, off the
    // end of the face; on a strip the thing they overflow INTO is the count.
    expect(nameAnchor(AT).x + nameWidthBudget(AT)).toBeLessThan(replicaAnchor(AT).x);
  });

  it("still leaves room for a plausible name", () => {
    // `NoSQL Store` is about 88px at 15px semibold. A budget that could not hold
    // the registry's own longest name would ellipsise every node on the board.
    expect(nameWidthBudget(AT)).toBeGreaterThan(88);
  });

  it("does not change when the node moves", () => {
    expect(nameWidthBudget({ x: 500, y: -200 })).toBeCloseTo(nameWidthBudget(AT), 6);
  });
});

describe("the utilisation gauge", () => {
  it("runs edge to edge along the foot", () => {
    // Full-bleed is the point: every node's gauge starts and ends at the same
    // place, so two of them are directly comparable lengths.
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    expect(track.minY).toBe(node.minY);
    expect(track.maxY).toBeLessThan(node.minY + 12);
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
   * The gauge cannot show 320% — it runs out of node. Clamping keeps a saturated
   * node from drawing its fill off the far side of its own face and across
   * whatever is behind it. The figure lives in the hover reveal instead.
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
