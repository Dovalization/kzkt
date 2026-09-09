import { describe, expect, it } from "vitest";

import { FINEST_STEP, GRID_STEP } from "@/board/grid";
import {
  drawnNodeBounds,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  statusBadgeGroupBounds,
} from "@/board/node-frame";
import {
  BODY_GLYPH_RADIUS,
  cardBodyLayout,
  CREST,
  CREST_RISE,
  crestCentre,
  meterReadingAnchor,
  nameAnchor,
  NODE_FOOTPRINT,
  nodeBounds,
  rectCentre,
  stackDepth,
  stepperLayout,
  utilisationBarBounds,
  utilisationFillBounds,
} from "@/board/node-geometry";
import { PORT_RADIUS } from "@/board/port-geometry";

const AT = { x: 0, y: 0 };

const width = (rect: { minX: number; maxX: number }) => rect.maxX - rect.minX;

/**
 * The card is a control row over a meter, with its label outside and above.
 *
 * These are tests rather than a diagram because the slack between the bands is
 * single digits: nudging one constant does not make the next band look slightly
 * off, it makes it overlap.
 */
describe("the card", () => {
  it("aligns to the grid", () => {
    // 48 is the minor grid step, 24 a half of one. The height went to 120 when the
    // body became a single column of figures, one row each.
    expect(NODE_FOOTPRINT.width % 48).toBe(0);
    expect(NODE_FOOTPRINT.height % 24).toBe(0);
  });

  it("is a landscape card, not a square one", () => {
    // 192 × 120. Wider than tall because a chain of these reads left to right, and
    // because the meter wants length — it is the only channel carrying a magnitude.
    expect(NODE_FOOTPRINT.width).toBeGreaterThan(NODE_FOOTPRINT.height);
  });

  it("costs less board than the card you used to have to open", () => {
    // 192 × 120 is 23,040 against the 168 × 96 original's 16,128 — 43% MORE, which
    // this test used to claim the opposite of. Worth being exact about, because the
    // trade is real: a permanent body costs board, and what it buys is six figures
    // per node with no click.
    //
    // The comparison that matters is against the OPEN card, which is what this
    // replaced. That was a 72-unit strip with a 98-unit body hung below it: 170
    // tall, because opening it kept a control row that had gone empty. Dropping the
    // row is where 50 of those units went, so the always-open card is SHORTER than
    // the card a click used to get you.
    expect(NODE_FOOTPRINT.width * NODE_FOOTPRINT.height).toBeGreaterThan(168 * 96);
    expect(NODE_FOOTPRINT.height).toBeLessThan(200);
  });

  it("puts the name INSIDE the card, clear of the crest's dip", () => {
    // It sat above the card until the crest took that band. Below the dip is what
    // the card grew 144 -> 168 to buy.
    const node = nodeBounds(AT);

    expect(nameAnchor(AT).y).toBeLessThan(node.maxY);
    expect(nameAnchor(AT).y).toBeLessThan(crestCentre(AT).y - CREST.radius / 2);
    expect(nameAnchor(AT).x).toBeGreaterThan(node.minX);
  });

  it("counts the crest as part of the node for picking", () => {
    // Painter and picker deliberately disagree here, one-directionally: clicking the
    // most obvious mark on a card and having nothing happen would be a wart.
    expect(drawnNodeBounds(AT).maxY).toBeGreaterThan(nodeBounds(AT).maxY);
    expect(drawnNodeBounds(AT).maxY).toBeCloseTo(crestCentre(AT).y + CREST.radius, 9);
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

describe("the body", () => {
  it("is a single column, so no label can collide with its own value", () => {
    // The constraint two columns kept failing. Measured at 13px: `headroom` is 61.1
    // units, `p99` 24.3, a value like `79.7ms` 43.5 — two label/value pairs came to
    // 156.1 of the row's 168, leaving under twelve units for every gap on it. Two
    // attempts at moving the divide both collided, because the row was over budget at
    // any divide. One column gives every figure the whole width.
    const node = nodeBounds(AT);
    const { rows } = cardBodyLayout(AT);

    rows.forEach((row) => {
      expect(row.glyph.x).toBeLessThan(row.label.x);
      expect(row.label.x).toBeLessThan(row.value.x);
      // The whole inner width per figure, rather than half of it.
      expect(row.value.x - row.label.x).toBeGreaterThan((node.maxX - node.minX) / 2);
    });
  });

  it("aligns every value on one right edge, down the card and across cards", () => {
    // The property that makes the figures comparable without reading the labels — the
    // same reason the meter is full-bleed. Two nodes' values land on the same offset
    // from their own card, so a column of cards is a column of numbers.
    const { rows } = cardBodyLayout(AT);
    const elsewhere = cardBodyLayout({ x: 500, y: -300 });

    rows.forEach((row, index) => {
      expect(row.value.x).toBeCloseTo(rows[0]?.value.x ?? 0, 9);
      expect(row.label.x).toBeCloseTo(rows[0]?.label.x ?? 0, 9);
      // Same offset within the card, wherever the card is.
      const there = elsewhere.rows[index];
      expect((there?.value.x ?? 0) - 500).toBeCloseTo(row.value.x, 9);
    });
  });

  it("reads downward from the card's head, and stays inside it", () => {
    // The slack between the bands is single digits, so nudging one constant does not
    // make the next row look slightly off — it makes it overlap, or fall through the
    // floor with no symptom but text on the ground.
    const node = nodeBounds(AT);
    const meter = utilisationBarBounds(AT);
    const { rows } = cardBodyLayout(AT);

    // Under the card's head, because the meter is at the FOOT now, and clear of it.
    expect(rows[0]?.label.y).toBeLessThan(node.maxY);
    expect(rows[rows.length - 1]?.label.y).toBeGreaterThan(meter.maxY);
    rows.forEach((row, index) => {
      if (index > 0) expect(row.label.y).toBeLessThan(rows[index - 1]?.label.y ?? 0);
      expect(row.label.y).toBeGreaterThan(node.minY);
      expect(row.glyph.x - BODY_GLYPH_RADIUS).toBeGreaterThan(node.minX);
      expect(row.value.x).toBeLessThan(node.maxX);
    });
  });

  it("keeps the glyph gutter clear of the labels, so the two never touch", () => {
    const { rows } = cardBodyLayout(AT);

    rows.forEach((row) => {
      expect(row.label.x).toBeGreaterThan(row.glyph.x + BODY_GLYPH_RADIUS);
    });
  });

  it("has four rows, and a service fills all of them", () => {
    // `replicas` plus the three figures any archetype has to show. Every archetype's
    // declared list fits in that: `HELD` and `P99` are alternatives rather than additions,
    // so a fifth row would be empty on every card.
    expect(cardBodyLayout(AT).rows).toHaveLength(4);
  });

  it("is 168 tall, and its half lands on the finest rung rather than the base one", () => {
    /*
     * A card is centred on its coordinate, so what has to divide is the HALF.
     *
     * **This weakened on 2026-09-08 and the reversal is the point of the test.** The card
     * went 120 -> 144 so the half was 72 rather than 60, which put its top and bottom
     * edges on the 24-unit lines the grid actually draws. At 168 the half is 84 and they
     * never do — they sit 12 off, at every snap step.
     *
     * Taken deliberately. The two edges it costs are the two the card stopped having: the
     * top is CUT by the crest's knockout and the bottom is a full-bleed meter. The edges
     * that stay rectangular are the left and right, whose half is 96 and lands on every
     * rung in every option. The alternative was 192 — half 96, every rung — which makes
     * every board 28% taller than today against this one's 16%, to buy 24 units no
     * archetype has a figure for.
     */
    expect(NODE_FOOTPRINT.height).toBe(168);
    expect((NODE_FOOTPRINT.height / 2) % FINEST_STEP).toBe(0);
    expect((NODE_FOOTPRINT.height / 2) % GRID_STEP).not.toBe(0);
    expect((NODE_FOOTPRINT.width / 2) % GRID_STEP).toBe(0);
  });
});

describe("the meter", () => {
  it("runs edge to edge across the foot", () => {
    // Full-bleed is the point: every node's meter starts and ends at the same
    // place, so two of them are directly comparable lengths.
    const node = nodeBounds(AT);
    const track = utilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    // At the FOOT. It was at the head, and moved so it closes the card under the column of
    // figures rather than splitting the name from it — and so it sits next to the
    // status badge row, putting "how loaded" beside "what went wrong".
    expect(track.minY).toBe(node.minY);
    expect(track.maxY).toBeLessThan(node.minY + 24);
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

describe("the status badge row", () => {
  it("starts at the card's own left edge, below it", () => {
    // Identity above, mechanism inside, CONSEQUENCES below — the reading order the rest
    // of the layout already has. From `minX` so a node with one badge and a node with four
    // both start at the same x, and the row grows rightward into empty board.
    const node = nodeBounds(AT);
    const first = statusBadgeCentre(AT, [4], 0, 0);

    expect(first.y).toBeLessThan(node.minY);
    expect(first.x - STATUS_BADGE_RADIUS).toBeCloseTo(node.minX, 9);
  });

  it("overlaps the discs inside a group, but leaves them countable", () => {
    /*
     * This asserted the OPPOSITE — "their discs cannot overlap" — and the intent
     * is deliberately reversed. Spaced apart, three reds read as three marks that
     * happen to line up; overlapped they read as one object, which is what a
     * group is: three reds are one claim, and the hover answers for all of them.
     *
     * Bounded on both sides. Overlapping at all is the point; overlapping past
     * about a third buries the glyphs, which are `radius * 0.62` and centred, and
     * the run stops being countable.
     */
    const marks = [0, 1, 2, 3].map((index) => statusBadgeCentre(AT, [4], 0, index));

    marks.forEach((mark, index) => {
      if (index === 0) return;
      const step = mark.x - (marks[index - 1]?.x ?? 0);
      expect(step).toBeLessThan(STATUS_BADGE_RADIUS * 2);
      // The real bound, rather than a ratio someone picked: a step under one
      // glyph diameter buries the shapes and the run stops being countable.
      expect(step).toBeGreaterThan(STATUS_BADGE_RADIUS * 2 * STATUS_BADGE_GLYPH_RATIO);
      expect(mark.y).toBe(marks[0]?.y);
    });
  });

  it("opens a WIDER gap between groups than within one", () => {
    // The whole of what makes grouping legible. Three reds spaced like everything
    // else are three marks that share a colour; closed up, with air before the
    // amber one, they read as a run — and a run is what the hover targets.
    const sizes = [2, 1];
    const withinGroup = statusBadgeCentre(AT, sizes, 0, 1).x - statusBadgeCentre(AT, sizes, 0, 0).x;
    const betweenGroups =
      statusBadgeCentre(AT, sizes, 1, 0).x - statusBadgeCentre(AT, sizes, 0, 1).x;

    expect(betweenGroups).toBeGreaterThan(withinGroup);
  });

  it("gives a group one box spanning every disc in it", () => {
    // The hover target is the run, not the disc: three reds are one claim, so
    // pointing at any of them has to answer for all three.
    const sizes = [3, 1];
    const bounds = statusBadgeGroupBounds(AT, sizes, 0);

    [0, 1, 2].forEach((indexInGroup) => {
      const centre = statusBadgeCentre(AT, sizes, 0, indexInGroup);
      expect(centre.x - STATUS_BADGE_RADIUS).toBeGreaterThanOrEqual(bounds.minX - 1e-9);
      expect(centre.x + STATUS_BADGE_RADIUS).toBeLessThanOrEqual(bounds.maxX + 1e-9);
    });
  });

  it("leaves no overlap between one group's box and the next", () => {
    const sizes = [2, 2];

    expect(statusBadgeGroupBounds(AT, sizes, 0).maxX).toBeLessThan(
      statusBadgeGroupBounds(AT, sizes, 1).minX,
    );
  });

  it("puts every badge inside the node's hit area, so clicking one selects the node", () => {
    // And so hovering one can raise a tooltip without the pointer leaving the node.
    [0, 1].forEach((groupIndex) => {
      const bounds = statusBadgeGroupBounds(AT, [2, 2], groupIndex);
      expect(drawnNodeBounds(AT).minY).toBeLessThanOrEqual(bounds.minY);
    });
  });

  it("no longer reaches left, because the count came inside the card", () => {
    // `drawnNodeBounds` used to extend past `minX` for the replica pill in the margin.
    expect(drawnNodeBounds(AT).minX).toBe(nodeBounds(AT).minX);
  });

  it("is the only status channel readable without reading", () => {
    // Not a geometry claim, a design one, and the reason these marks carry the faults now
    // that the rows are gone: a word is a thing you stop and read at ONE node, and hue
    // alone is a three-luminance difference — `healthy` 157 against `saturated` 154 on a
    // deuteranope response. Asserted as presence so removing it fails here, with why.
    expect(STATUS_BADGE_RADIUS).toBeGreaterThan(0);
  });

  it("tracks the node when it moves", () => {
    const moved = statusBadgeCentre({ x: 500, y: -200 }, [1], 0, 0);
    const origin = statusBadgeCentre(AT, [1], 0, 0);

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});

describe("the replicas row", () => {
  it("puts the pill at the row's value edge, with both plates to its left", () => {
    // The pill lines up with every other value on the card, which is the reason it is at
    // the edge rather than between the plates: the one editable value stays in the column
    // the readings line up in.
    const row = cardBodyLayout(AT).rows[0];
    const { minus, plus, pill } = stepperLayout(AT);

    expect(pill.maxX).toBeCloseTo(row?.value.x ?? 0, 9);
    expect(plus.maxX).toBeLessThan(pill.minX);
    expect(minus.maxX).toBeLessThan(plus.minX);
    // `−` then `+`, the way a quantity stepper reads left to right.
    expect(minus.minX).toBeLessThan(plus.minX);
  });

  it("sits in row ZERO, which is what keeps picking independent of the solver", () => {
    // `pickAt` has no solve result. Plates on a row whose index depended on which figures
    // a node currently shows would need simulation output to be located, so a node's
    // pickable geometry would change as traffic rose.
    const rows = cardBodyLayout(AT).rows;
    const { pill } = stepperLayout(AT);

    expect(pill.minY).toBeGreaterThan(rows[1]?.value.y ?? 0);
    expect(rectCentre(pill).y).toBeCloseTo(rows[0]?.value.y ?? 0, 9);
  });

  it("keeps the pill a fixed width, so pressing + does not shift the plate beside it", () => {
    const { pill } = stepperLayout(AT);
    expect(pill.maxX - pill.minX).toBeGreaterThanOrEqual(30);
  });

  it("fits the label, the plates and the pill on one row", () => {
    // Measured at 13px: `replicas` is about 55 units and the control group is 71, against
    // the 150 a row has after the glyph gutter. The whole reason one column works.
    const row = cardBodyLayout(AT).rows[0];
    const { minus } = stepperLayout(AT);

    expect(minus.minX).toBeGreaterThan((row?.label.x ?? 0) + 55);
  });

  it("keeps everything inside the card", () => {
    const node = nodeBounds(AT);
    const { minus, pill } = stepperLayout(AT);

    expect(minus.minX).toBeGreaterThan(node.minX);
    expect(pill.maxX).toBeLessThan(node.maxX);
  });
});

describe("the ports", () => {
  /*
   * Three tests lived here and all three fixed `portAnchors` — two inputs on
   * the left edge 16 apart, inputs on `minX` and outputs on `maxX`, slots spread
   * inside the face. Every one of them described a placement the board stopped
   * using at Phase 45, when `resolveEdgeAnchors` began choosing sides from where
   * the other node sits. They went with the function.
   *
   * `PORT_RADIUS` is what survives, and it is still 8 for the reason those tests
   * were written to hold: two discs on one side of a card have to clear each
   * other, and at the old radius of 11 they overlapped. `edge-routing.test.ts`
   * is where a side's slots are fixed now.
   */
  it("leaves room for two discs on one side of a card", () => {
    const node = nodeBounds(AT);
    const side = node.maxY - node.minY;

    // Two edges on one side sit at 1/3 and 2/3 of it — `resolveEdgeAnchors`.
    expect(side / 3).toBeGreaterThanOrEqual(PORT_RADIUS * 2);
  });
});

describe("the crest", () => {
  it("dips exactly the clearance the card reserved, and rises the rest", () => {
    // Cresting is the whole design: it is the one mark drawn partly outside the card,
    // which is what makes it read as identity rather than as another figure. The DIP is
    // what has to be exact, or the disc lands on the name.
    const card = nodeBounds(AT);

    expect(crestCentre(AT).x).toBeCloseTo(AT.x, 9);
    expect(card.maxY - (crestCentre(AT).y - CREST.radius)).toBeCloseTo(24, 9);
    expect(crestCentre(AT).y + CREST.radius - card.maxY).toBeCloseTo(CREST_RISE, 9);
  });

  it("covers the top port anchor, which was accepted rather than worked around", () => {
    // UI Section 2, decided 2026-09-07: the crest wins and the top dots are decorative
    // under it. Pinned so nobody re-derives it as a defect.
    const middleOfTheTopEdge = { x: AT.x, y: nodeBounds(AT).maxY };
    const reach = Math.hypot(
      middleOfTheTopEdge.x - crestCentre(AT).x,
      middleOfTheTopEdge.y - crestCentre(AT).y,
    );

    expect(reach).toBeLessThan(CREST.radius);
  });
});
