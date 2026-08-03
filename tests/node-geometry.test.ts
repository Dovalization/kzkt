import { describe, expect, it } from "vitest";

import {
  cardBounds,
  CONTROL_RADIUS,
  controlCentre,
  meterReadingAnchor,
  nameAnchor,
  NODE_FOOTPRINT,
  nodeBounds,
  nodeHitBounds,
  rectCentre,
  replicaBadgeBounds,
  stackDepth,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  stepperLayout,
  TYPE_ICON_RADIUS,
  typeIconCentre,
  utilisationBarBounds,
  utilisationFillBounds,
} from "@/engine/node-geometry";
import { PORT_RADIUS, portAnchors } from "@/engine/port-geometry";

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
 * The card is a control row over a meter, with its label outside and above.
 *
 * These are tests rather than a diagram because the slack between the bands is
 * single digits: nudging one constant does not make the next band look slightly
 * off, it makes it overlap.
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

  it("hangs the count in the left margin, leaving the name unbounded", () => {
    const node = nodeBounds(AT);
    const badge = replicaBadgeBounds(AT);

    // OUTSIDE the card to the left, with the mark and name still flush to `minX`.
    // This is what lets a name be any length: nothing sits to the right of it.
    expect(badge.maxX).toBeLessThan(node.minX);
    expect(rectCentre(badge).y).toBeCloseTo(nameAnchor(AT).y, 9);
    expect(typeIconCentre(AT).x - TYPE_ICON_RADIUS).toBeCloseTo(node.minX, 9);
    expect(nameAnchor(AT).x).toBeGreaterThan(typeIconCentre(AT).x);
  });

  it("puts nothing to the right of the name at all", () => {
    // The rule the placement exists for. `PostgreSQL Primary (eu-west-1)` ran into
    // a pill against `maxX`, which bounded the name whether or not anything
    // measured it — and is why `fitName` no longer needs to exist.
    expect(replicaBadgeBounds(AT).maxX).toBeLessThan(nameAnchor(AT).x);
    expect(statusBadgeCentre(AT).y).toBeLessThan(nameAnchor(AT).y);
  });

  it("reaches the badge with its hit area, so the whole stack selects", () => {
    expect(nodeHitBounds(AT).maxY).toBeGreaterThanOrEqual(replicaBadgeBounds(AT).maxY);
  });

  it("keeps the badge a fixed width, so pressing + does not shift the name", () => {
    // Fitted to its text, `×9` becoming `×10` would nudge the icon and the name a
    // few units right — a badge that jitters draws the eye to the wrong thing.
    expect(replicaBadgeBounds(AT).maxX - replicaBadgeBounds(AT).minX).toBeGreaterThan(30);
  });

  it("puts the label OUTSIDE, above the card", () => {
    // The whole reason the stepper could become permanent: the name no longer
    // competes with it for the row's width.
    const node = nodeBounds(AT);

    expect(nameAnchor(AT).y).toBeGreaterThan(node.maxY);
    expect(typeIconCentre(AT).y).toBeCloseTo(nameAnchor(AT).y, 9);
    expect(typeIconCentre(AT).x).toBeLessThan(nameAnchor(AT).x);
  });

  it("stacks the stepper under the count, in the margin", () => {
    const node = nodeBounds(AT);
    const badge = replicaBadgeBounds(AT);
    const stepper = stepperLayout(AT);

    // Outside the card, in one column with the pill: the reading and the two
    // things that change it, none of it taking room inside the card.
    expect(stepper.plus.maxX).toBeLessThan(node.minX);
    expect(rectCentre(stepper.plus).x).toBeCloseTo(rectCentre(badge).x, 9);
    expect(rectCentre(stepper.minus).x).toBeCloseTo(rectCentre(badge).x, 9);

    // `+` above `−`, the way a number input's spinner arrows go. Up is more.
    expect(stepper.plus.maxY).toBeLessThanOrEqual(badge.minY);
    expect(stepper.minus.maxY).toBeLessThan(stepper.plus.minY);
  });

  it("keeps the plates smaller than the pill above them", () => {
    // 28 units was sized for a horizontal pair on a 192-unit row. Stacked in a
    // margin, a plate as wide as the pill reads as a third badge rather than as
    // its controls.
    const badge = replicaBadgeBounds(AT);
    const plate = stepperLayout(AT).plus;

    expect(plate.maxX - plate.minX).toBeLessThan(badge.maxX - badge.minX);
  });

  it("counts the label as part of the node for picking", () => {
    // Painter and picker deliberately disagree here, one-directionally: clicking a
    // node's name and having nothing happen would be a wart.
    expect(nodeHitBounds(AT).maxY).toBeGreaterThan(nameAnchor(AT).y);
    expect(nodeHitBounds(AT).maxY).toBeGreaterThan(nodeBounds(AT).maxY);
  });
});

describe("replicas, said two ways", () => {
  it("stacks one edge per replica beyond the first, capped", () => {
    expect(stackDepth(1)).toBe(0);
    expect(stackDepth(2)).toBe(1);
    expect(stackDepth(3)).toBe(2);
    // Capped rather than growing into a smear. The count beside it stays exact.
    expect(stackDepth(40)).toBe(stackDepth(4));
  });

  it("puts the meter reading on the meter", () => {
    const track = utilisationBarBounds(AT);
    const reading = meterReadingAnchor(AT);

    expect(reading.y).toBeGreaterThan(track.minY);
    expect(reading.y).toBeLessThan(track.maxY);
  });
});

describe("the row", () => {
  it("sits below the meter, holding the chevron", () => {
    // Name, then load, then the control — the state you react to above the thing
    // you reach for. The stepper left for the margin; the chevron is what remains.
    expect(controlCentre(AT).y + CONTROL_RADIUS).toBeLessThan(utilisationBarBounds(AT).minY);
    expect(controlCentre(AT).y - CONTROL_RADIUS).toBeGreaterThan(nodeBounds(AT).minY);
  });
});

describe("the control", () => {
  it("cannot collide with the status badge, which is on another band entirely", () => {
    // They shared the card's top-right corner until the meter took that band. The
    // badge is below the card now and the chevron inside it, so there is nothing
    // left to reconcile — which is why this asserts separation rather than order.
    expect(statusBadgeCentre(AT).y + STATUS_BADGE_RADIUS).toBeLessThan(
      controlCentre(AT).y - CONTROL_RADIUS,
    );
  });

  it("sits wholly inside the face", () => {
    const node = nodeBounds(AT);
    expect(controlCentre(AT).y + CONTROL_RADIUS).toBeLessThan(node.maxY);
    expect(controlCentre(AT).x + CONTROL_RADIUS).toBeLessThan(node.maxX);
  });
});

describe("the meter", () => {
  it("runs edge to edge across the top", () => {
    // Full-bleed is the point: every node's meter starts and ends at the same
    // place, so two of them are directly comparable lengths.
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    expect(track.maxY).toBe(node.maxY);
    expect(track.minY).toBeGreaterThan(node.maxY - 24);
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
   * The meter cannot show 320% — it runs out of card. Clamping keeps a saturated
   * node from drawing its fill off the far side of its own casing and across
   * whatever is behind it. `used / total` on the meter carries the real figure.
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

describe("the status badge", () => {
  it("sits below the card, left-aligned with it", () => {
    // Identity above, mechanism inside, CONSEQUENCES below. A warning is neither
    // part of what a node is nor one of its controls, and this band has the whole
    // width — which is what `breakerOpen` and rule findings will want.
    const node = nodeBounds(AT);
    const centre = statusBadgeCentre(AT);

    expect(centre.y).toBeLessThan(node.minY);
    expect(centre.x - STATUS_BADGE_RADIUS).toBeCloseTo(node.minX, 9);
  });

  it("follows the foot of an open card down", () => {
    // Hung off `cardBounds`, not `nodeBounds` — otherwise the body would grow over
    // the top of it.
    expect(statusBadgeCentre(AT, 1).y).toBeLessThan(statusBadgeCentre(AT, 0).y);
    expect(statusBadgeCentre(AT, 1).y + STATUS_BADGE_RADIUS).toBeLessThan(
      cardBounds(AT, 1).minY + 1,
    );
  });

  it("is inside the node's hit area, so clicking a warning selects the node", () => {
    expect(nodeHitBounds(AT).minY).toBeLessThanOrEqual(
      statusBadgeCentre(AT).y - STATUS_BADGE_RADIUS,
    );
    // Same for the pill out in the left margin.
    expect(nodeHitBounds(AT).minX).toBeLessThanOrEqual(replicaBadgeBounds(AT).minX);
  });

  it("is the only non-colour status channel a closed card has", () => {
    // Not a geometry claim, a design one, and the reason this badge survives: drop
    // it and `healthy` against `saturated` is a three-luminance difference on the
    // outline. Asserted as presence so removing it fails here, with the reason.
    expect(STATUS_BADGE_RADIUS).toBeGreaterThan(0);
  });

  it("tracks the node when it moves", () => {
    const moved = statusBadgeCentre({ x: 500, y: -200 });
    const origin = statusBadgeCentre(AT);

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
  it("leads the label line, flush with the card's left edge", () => {
    // Flush rather than inset: the badge above it starts at `minX` too, and the
    // three bands above the card share one left edge on purpose.
    expect(nameAnchor(AT).x).toBeGreaterThan(typeIconCentre(AT).x + TYPE_ICON_RADIUS);
    expect(typeIconCentre(AT).x - TYPE_ICON_RADIUS).toBeCloseTo(nodeBounds(AT).minX, 9);
  });
});
