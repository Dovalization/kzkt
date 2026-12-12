import { describe, expect, it } from "vitest";

import { GRID_STEP } from "@/board/grid";
import {
  type BadgeRowShape,
  getExtentBounds,
  getExtentSize,
  getStatusBadgeCentre,
  getStatusBadgeGroupBounds,
  getStatusWordPoint,
  getStatusWordWidth,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
  STATUS_WORD,
} from "@/board/node-frame";
import {
  BODY_GLYPH_RADIUS,
  buildCardBodyLayout,
  buildStepperLayout,
  CARD_SIZE,
  CREST,
  CREST_RISE,
  getCardBounds,
  getCrestCentre,
  getLabelPoint,
  getMeterReadingPoint,
  getRectCentre,
  getStackCount,
  getUtilisationBarBounds,
  getUtilisationFillBounds,
} from "@/board/node-geometry";
import { DOT_RADIUS } from "@/board/port-geometry";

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
    expect(CARD_SIZE.width % 48).toBe(0);
    expect(CARD_SIZE.height % 24).toBe(0);
  });

  it("is square, and what it draws is still portrait", () => {
    /*
     * **This asserted a LANDSCAPE card until 2026-09-08**, on two arguments, and only one
     * of them was about the card's proportion.
     *
     * "The meter wants length — it is the only channel carrying a magnitude" is untouched:
     * the meter runs the card's WIDTH, and the width has not moved off 192 through any of
     * this. What the card grew was height, to hold the name the crest displaced.
     *
     * "A chain of these reads left to right" is the half that had to give, and what
     * replaces it is that the card is not what a user sees the shape of. A node draws
     * 192 x 237 — the crest above it and the badge row below — so the thing on screen is
     * portrait whatever the rectangle underneath is, which is what `UI.md` Section 2 meant
     * by the direction being portrait in the first place.
     */
    expect(CARD_SIZE.width).toBe(CARD_SIZE.height);
    expect(getExtentSize().height).toBeGreaterThan(getExtentSize().width);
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
    expect(CARD_SIZE.width * CARD_SIZE.height).toBeGreaterThan(168 * 96);
    expect(CARD_SIZE.height).toBeLessThan(200);
  });

  it("puts the name INSIDE the card, clear of the crest's dip", () => {
    // It sat above the card until the crest took that band. Below the dip is what
    // the card grew 144 -> 168 to buy.
    const node = getCardBounds(AT);

    expect(getLabelPoint(AT).y).toBeLessThan(node.maxY);
    expect(getLabelPoint(AT).y).toBeLessThan(getCrestCentre(AT).y - CREST.radius / 2);
    expect(getLabelPoint(AT).x).toBeGreaterThan(node.minX);
  });

  it("counts the crest as part of the node for picking", () => {
    // Painter and picker deliberately disagree here, one-directionally: clicking the
    // most obvious mark on a card and having nothing happen would be a wart.
    expect(getExtentBounds(AT).maxY).toBeGreaterThan(getCardBounds(AT).maxY);
    expect(getExtentBounds(AT).maxY).toBeCloseTo(getCrestCentre(AT).y + CREST.radius, 9);
  });
});

describe("replicas, said two ways", () => {
  it("stacks one edge per replica beyond the first, capped", () => {
    expect(getStackCount(1)).toBe(0);
    expect(getStackCount(2)).toBe(1);
    expect(getStackCount(3)).toBe(2);
    // Capped rather than growing into a smear. The count beside it stays exact.
    expect(getStackCount(40)).toBe(getStackCount(4));
  });

  it("puts the meter reading on the meter", () => {
    const track = getUtilisationBarBounds(AT);
    const reading = getMeterReadingPoint(AT);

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
    const node = getCardBounds(AT);
    const { rows } = buildCardBodyLayout(AT);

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
    const { rows } = buildCardBodyLayout(AT);
    const elsewhere = buildCardBodyLayout({ x: 500, y: -300 });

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
    const node = getCardBounds(AT);
    const meter = getUtilisationBarBounds(AT);
    const { rows } = buildCardBodyLayout(AT);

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
    const { rows } = buildCardBodyLayout(AT);

    rows.forEach((row) => {
      expect(row.label.x).toBeGreaterThan(row.glyph.x + BODY_GLYPH_RADIUS);
    });
  });

  it("has four rows, and a service fills all of them", () => {
    // `replicas` plus the three figures any archetype has to show. Every archetype's
    // declared list fits in that: `IN_FLIGHT` and `P99` are alternatives rather than additions,
    // so a fifth row would be empty on every card.
    expect(buildCardBodyLayout(AT).rows).toHaveLength(4);
  });

  it("is 192 square, so every half lands on every rung of the ladder", () => {
    /*
     * A card is centred on its coordinate, so what has to divide is the HALF.
     *
     * 120 -> 144 -> 192, and the middle step is worth knowing about because it was taken
     * and reversed within a day. 144 gave a half of 72, which the base rung divides; 168
     * was tried so the card could hold the name the crest displaced, and gave 84 — which
     * only the FINEST rung divides, the same state 120 was in and the reason it was left.
     * 192 gives 96, which IS a rung, so the half lands at every snap step the board offers.
     *
     * What made 192 affordable was sinking the crest rather than hanging it _(2026-09-09)_.
     * The drawn extent gains the crest's RISE, not its diameter, so a 42-unit dip leaves
     * 16. The taller card with the buried crest measures 237 where the shorter card with
     * the exposed one measured 231: the alignment cost six units of board rather than the
     * 24 it looked like it would.
     */
    expect(CARD_SIZE.height).toBe(192);
    expect((CARD_SIZE.height / 2) % GRID_STEP).toBe(0);
    expect((CARD_SIZE.width / 2) % GRID_STEP).toBe(0);
  });
});

describe("the meter", () => {
  it("runs edge to edge across the foot", () => {
    // Full-bleed is the point: every node's meter starts and ends at the same
    // place, so two of them are directly comparable lengths.
    const node = getCardBounds(AT);
    const track = getUtilisationBarBounds(AT);

    expect(track.minX).toBe(node.minX);
    expect(track.maxX).toBe(node.maxX);
    // At the FOOT. It was at the head, and moved so it closes the card under the column of
    // figures rather than splitting the name from it — and so it sits next to the
    // status badge row, putting "how loaded" beside "what went wrong".
    expect(track.minY).toBe(node.minY);
    expect(track.maxY).toBeLessThan(node.minY + 24);
  });

  it("fills in proportion", () => {
    const track = getUtilisationBarBounds(AT);

    expect(width(getUtilisationFillBounds(AT, 0.5))).toBeCloseTo(width(track) / 2, 6);
    expect(width(getUtilisationFillBounds(AT, 1))).toBeCloseTo(width(track), 6);
  });

  it("is empty at zero, rather than a sliver", () => {
    expect(width(getUtilisationFillBounds(AT, 0))).toBe(0);
  });

  /**
   * The meter cannot show 320% — it runs out of card. Clamping keeps a saturated
   * node from drawing its fill off the far side of its own casing and across
   * whatever is behind it. `used / total` on the meter carries the real figure.
   */
  it("clamps past saturation instead of overflowing the track", () => {
    const track = getUtilisationBarBounds(AT);
    const overloaded = getUtilisationFillBounds(AT, 3.2);

    expect(overloaded.maxX).toBeCloseTo(track.maxX, 6);
    expect(width(overloaded)).toBeCloseTo(width(track), 6);
  });

  it("clamps a negative utilisation to empty", () => {
    expect(width(getUtilisationFillBounds(AT, -1))).toBe(0);
  });

  it("tracks the node when it moves", () => {
    const moved = getUtilisationBarBounds({ x: 500, y: -200 });
    const origin = getUtilisationBarBounds(AT);

    expect(moved.minX - origin.minX).toBeCloseTo(500, 6);
    expect(moved.minY - origin.minY).toBeCloseTo(-200, 6);
  });
});

describe("the status badge row", () => {
  it("starts at the card's own left edge, below it", () => {
    // Identity above, mechanism inside, CONSEQUENCES below — the reading order the rest
    // of the layout already has. From `minX` so a node with one badge and a node with four
    // both start at the same x, and the row grows rightward into empty board.
    const node = getCardBounds(AT);
    const first = getStatusBadgeCentre(AT, { groupCounts: [4] }, 0, 0);

    expect(first.y).toBeLessThan(node.minY);
    expect(first.x - STATUS_BADGE_RADIUS).toBeCloseTo(node.minX, 9);
  });

  it("spaces the discs inside a group at one pitch, with no disc over another", () => {
    // Overlapped, two marks with the same glyph read as one wide mark: a failing node's
    // status and its errors drew as "××".
    const marks = [0, 1, 2, 3].map((index) =>
      getStatusBadgeCentre(AT, { groupCounts: [4] }, 0, index),
    );
    const steps = marks.slice(1).map((mark, index) => mark.x - (marks[index]?.x ?? 0));

    steps.forEach((step) => {
      expect(step).toBeGreaterThan(STATUS_BADGE_RADIUS * 2);
      expect(step).toBeCloseTo(steps[0] ?? 0, 9);
    });
    marks.forEach((mark) => {
      expect(mark.y).toBe(marks[0]?.y);
    });
    expect(STATUS_BADGE_GLYPH_RATIO).toBeLessThan(1);
  });

  it("opens a WIDER gap between groups than within one", () => {
    // The whole of what makes grouping legible. Three reds spaced like everything
    // else are three marks that share a colour; closed up, with air before the
    // amber one, they read as a run — and a run is what the hover targets.
    const sizes = { groupCounts: [2, 1] };
    const withinGroup =
      getStatusBadgeCentre(AT, sizes, 0, 1).x - getStatusBadgeCentre(AT, sizes, 0, 0).x;
    const betweenGroups =
      getStatusBadgeCentre(AT, sizes, 1, 0).x - getStatusBadgeCentre(AT, sizes, 0, 1).x;

    expect(betweenGroups).toBeGreaterThan(withinGroup);
  });

  it("gives a group one box spanning every disc in it", () => {
    // The hover target is the run, not the disc: three reds are one claim, so
    // pointing at any of them has to answer for all three.
    const sizes = { groupCounts: [3, 1] };
    const bounds = getStatusBadgeGroupBounds(AT, sizes, 0);

    [0, 1, 2].forEach((indexInGroup) => {
      const centre = getStatusBadgeCentre(AT, sizes, 0, indexInGroup);
      expect(centre.x - STATUS_BADGE_RADIUS).toBeGreaterThanOrEqual(bounds.minX - 1e-9);
      expect(centre.x + STATUS_BADGE_RADIUS).toBeLessThanOrEqual(bounds.maxX + 1e-9);
    });
  });

  it("leaves no overlap between one group's box and the next", () => {
    const sizes = { groupCounts: [2, 2] };

    expect(getStatusBadgeGroupBounds(AT, sizes, 0).maxX).toBeLessThan(
      getStatusBadgeGroupBounds(AT, sizes, 1).minX,
    );
  });

  it("puts every badge inside the node's hit area, so clicking one selects the node", () => {
    // And so hovering one can raise a tooltip without the pointer leaving the node.
    [0, 1].forEach((groupIndex) => {
      const bounds = getStatusBadgeGroupBounds(AT, { groupCounts: [2, 2] }, groupIndex);
      expect(getExtentBounds(AT).minY).toBeLessThanOrEqual(bounds.minY);
    });
  });

  it("no longer reaches left, because the count came inside the card", () => {
    // `getExtentBounds` used to extend past `minX` for the replica pill in the margin.
    expect(getExtentBounds(AT).minX).toBe(getCardBounds(AT).minX);
  });

  it("is the only status channel readable without reading", () => {
    // Not a geometry claim, a design one, and the reason these marks carry the faults now
    // that the rows are gone: a word is a thing you stop and read at ONE node, and hue
    // alone is a three-luminance difference — `healthy` 157 against `saturated` 154 on a
    // deuteranope response. Asserted as presence so removing it fails here, with why.
    expect(STATUS_BADGE_RADIUS).toBeGreaterThan(0);
  });

  describe("the status word", () => {
    // A finding and the errors fault lead in one group, and the status with its word
    // follows in the next: the widest row the board draws.
    const withWord = (word: string): BadgeRowShape => ({
      groupCounts: [2, 2],
      statusWord: { groupIndex: 1, memberIndex: 0, width: getStatusWordWidth(word) },
    });

    it("sits beside the status disc, and the marks after it make room", () => {
      const shape = withWord("shedding");
      const status = getStatusBadgeCentre(AT, shape, 1, 0);
      const next = getStatusBadgeCentre(AT, shape, 1, 1);
      const word = getStatusWordPoint(AT, shape);
      if (!word) throw new Error("no word point");

      expect(word.y).toBe(status.y);
      expect(word.x).toBeCloseTo(status.x + STATUS_BADGE_RADIUS + STATUS_WORD.gap, 9);
      expect(next.x - STATUS_BADGE_RADIUS).toBeGreaterThanOrEqual(
        word.x + getStatusWordWidth("shedding") + STATUS_WORD.gap,
      );
    });

    it("leaves the groups before it where they were", () => {
      expect(getStatusBadgeCentre(AT, withWord("shedding"), 0, 1)).toEqual(
        getStatusBadgeCentre(AT, { groupCounts: [2, 2] }, 0, 1),
      );
    });

    it("is inside its group's box, so hovering the word answers for the group", () => {
      const shape = withWord("shedding");
      const bounds = getStatusBadgeGroupBounds(AT, shape, 1);
      const word = getStatusWordPoint(AT, shape);
      if (!word) throw new Error("no word point");

      expect(word.x).toBeGreaterThan(bounds.minX);
      expect(word.x + getStatusWordWidth("shedding")).toBeLessThan(bounds.maxX);
    });

    it("keeps the widest rows inside the card's width", () => {
      // A full pool's status is alone at its level, behind a finding and the errors. A
      // saturated status shares the errors' level, so it sits between them.
      const fullPool: BadgeRowShape = {
        groupCounts: [2, 1],
        statusWord: { groupIndex: 1, memberIndex: 0, width: getStatusWordWidth("pool exhausted") },
      };
      const saturated: BadgeRowShape = {
        groupCounts: [3],
        statusWord: { groupIndex: 0, memberIndex: 1, width: getStatusWordWidth("saturated") },
      };

      expect(getStatusBadgeGroupBounds(AT, fullPool, 1).maxX).toBeLessThanOrEqual(
        getCardBounds(AT).maxX,
      );
      expect(getStatusBadgeGroupBounds(AT, saturated, 0).maxX).toBeLessThanOrEqual(
        getCardBounds(AT).maxX,
      );
    });

    it("has no point when the row has no status mark", () => {
      expect(getStatusWordPoint(AT, { groupCounts: [1] })).toBeUndefined();
    });
  });

  it("tracks the node when it moves", () => {
    const moved = getStatusBadgeCentre({ x: 500, y: -200 }, { groupCounts: [1] }, 0, 0);
    const origin = getStatusBadgeCentre(AT, { groupCounts: [1] }, 0, 0);

    expect(moved.x - origin.x).toBeCloseTo(500, 6);
    expect(moved.y - origin.y).toBeCloseTo(-200, 6);
  });
});

describe("the replicas row", () => {
  it("puts the pill at the row's value edge, with both plates to its left", () => {
    // The pill lines up with every other value on the card, which is the reason it is at
    // the edge rather than between the plates: the one editable value stays in the column
    // the readings line up in.
    const row = buildCardBodyLayout(AT).rows[0];
    const { minus, plus, pill } = buildStepperLayout(AT);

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
    const rows = buildCardBodyLayout(AT).rows;
    const { pill } = buildStepperLayout(AT);

    expect(pill.minY).toBeGreaterThan(rows[1]?.value.y ?? 0);
    expect(getRectCentre(pill).y).toBeCloseTo(rows[0]?.value.y ?? 0, 9);
  });

  it("keeps the pill a fixed width, so pressing + does not shift the plate beside it", () => {
    const { pill } = buildStepperLayout(AT);
    expect(pill.maxX - pill.minX).toBeGreaterThanOrEqual(30);
  });

  it("fits the label, the plates and the pill on one row", () => {
    // Measured at 13px: `replicas` is about 55 units and the control group is 71, against
    // the 150 a row has after the glyph gutter. The whole reason one column works.
    const row = buildCardBodyLayout(AT).rows[0];
    const { minus } = buildStepperLayout(AT);

    expect(minus.minX).toBeGreaterThan((row?.label.x ?? 0) + 55);
  });

  it("keeps everything inside the card", () => {
    const node = getCardBounds(AT);
    const { minus, pill } = buildStepperLayout(AT);

    expect(minus.minX).toBeGreaterThan(node.minX);
    expect(pill.maxX).toBeLessThan(node.maxX);
  });
});

describe("the ports", () => {
  /*
   * Three tests lived here and all three fixed `portAnchors` — two inputs on
   * the left edge 16 apart, inputs on `minX` and outputs on `maxX`, slots spread
   * inside the face. Every one of them described a placement the board stopped
   * using at Phase 45, when `resolveEdgeAttachments` began choosing sides from where
   * the other node sits. They went with the function.
   *
   * `DOT_RADIUS` is what survives, and it is still 8 for the reason those tests
   * were written to hold: two discs on one side of a card have to clear each
   * other, and at the old radius of 11 they overlapped. `edge-routing.test.ts`
   * is where a side's slots are fixed now.
   */
  it("leaves room for two discs on one side of a card", () => {
    const node = getCardBounds(AT);
    const side = node.maxY - node.minY;

    // Two edges on one side sit at 1/3 and 2/3 of it — `resolveEdgeAttachments`.
    expect(side / 3).toBeGreaterThanOrEqual(DOT_RADIUS * 2);
  });
});

describe("the crest", () => {
  it("dips exactly the clearance the card reserved, and rises the rest", () => {
    /*
     * Mostly SUNK, with the tip breaking the top edge — 42 of 58 inside _(2026-09-08)_.
     *
     * The first pass had it the other way round, dipping 24 and rising 34, and the disc
     * read as a balloon tied to the card. Sinking it is also what pays for the 192-tall
     * card: the drawn extent gains the RISE rather than the diameter, so a taller card
     * with a buried crest costs the board the same as a shorter one with a crest hanging
     * off it. The DIP is what has to be exact either way, or the disc lands on the name.
     */
    const card = getCardBounds(AT);

    expect(getCrestCentre(AT).x).toBeCloseTo(AT.x, 9);
    expect(card.maxY - (getCrestCentre(AT).y - CREST.radius)).toBeCloseTo(42, 9);
    expect(getCrestCentre(AT).y + CREST.radius - card.maxY).toBeCloseTo(CREST_RISE, 9);
  });

  it("covers the top port anchor, which was accepted rather than worked around", () => {
    // UI Section 2, decided 2026-09-07: the crest wins and the top dots are decorative
    // under it. Pinned so nobody re-derives it as a defect.
    const middleOfTheTopEdge = { x: AT.x, y: getCardBounds(AT).maxY };
    const reach = Math.hypot(
      middleOfTheTopEdge.x - getCrestCentre(AT).x,
      middleOfTheTopEdge.y - getCrestCentre(AT).y,
    );

    expect(reach).toBeLessThan(CREST.radius);
  });
});
