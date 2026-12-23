import { describe, expect, it } from "vitest";

import {
  buildEdgeLabelPlacements,
  buildStraightRuns,
  buildWrappedLines,
  type EdgeLabelMetrics,
  type EdgeLabelRequest,
  findEdgeLabelIconAt,
  getIconBox,
  getRowBox,
  isSegmentTouchingBox,
} from "@/board/edge-label-placement";

import type { Point } from "@/board/projection";

const CHARACTER_WIDTH = 7;

const measureWidth = (text: string): number => text.length * CHARACTER_WIDTH;

const metrics: EdgeLabelMetrics = {
  getTextWidth: measureWidth,
  lineHeight: 12,
  padding: { x: 5, y: 2 },
  gap: 6,
  markGap: 3,
  rowGap: 2,
  relaxedWidth: 200,
  spillWidth: 6,
  iconRadius: 10,
};

const horizontalPath = (length: number): Point[] => [
  { x: 100, y: 100 },
  { x: 100 + length, y: 100 },
];

const verticalPath = (length: number): Point[] => [
  { x: 100, y: 100 },
  { x: 100, y: 100 + length },
];

const request = (path: Point[], ...texts: string[]): EdgeLabelRequest => ({
  edgeId: "edge",
  rows: texts.map((text, index) => ({ key: `row-${index}`, text })),
  path,
});

const placeOne = (
  edgeRequest: EdgeLabelRequest,
  obstacles: {
    lines?: (readonly Point[])[];
    cards?: { minX: number; maxX: number; minY: number; maxY: number }[];
    boxes?: { minX: number; maxX: number; minY: number; maxY: number }[];
    hidden?: { minX: number; maxX: number; minY: number; maxY: number }[];
    viewport?: { minX: number; maxX: number; minY: number; maxY: number };
  } = {},
  placementMetrics: EdgeLabelMetrics = metrics,
) => {
  const placements = buildEdgeLabelPlacements(
    [edgeRequest],
    {
      lines: obstacles.lines ?? [edgeRequest.path],
      cards: obstacles.cards ?? [],
      boxes: obstacles.boxes ?? [],
      hidden: obstacles.hidden ?? [],
      ...(obstacles.viewport && { viewport: obstacles.viewport }),
    },
    placementMetrics,
  );
  const placement = placements.get(edgeRequest.edgeId);
  if (!placement) throw new Error("the edge should have a placement");

  return placement;
};

describe("buildWrappedLines", () => {
  it("keeps one line when it fits", () => {
    expect(buildWrappedLines("fetch line items", 200, measureWidth)).toEqual(["fetch line items"]);
  });

  it("wraps onto two lines that each fit, and loses no word", () => {
    const lines = buildWrappedLines("fetch line items", 100, measureWidth);

    expect(lines).toHaveLength(2);
    expect(lines?.every((line) => measureWidth(line) <= 100)).toBe(true);
    expect(lines?.join(" ")).toBe("fetch line items");
  });

  it("gives up when two lines are not enough", () => {
    expect(buildWrappedLines("every read and every write", 60, measureWidth)).toBeUndefined();
  });

  it("never takes a third line, however many words there are", () => {
    expect(buildWrappedLines("fetch line items", 40, measureWidth)).toBeUndefined();
  });

  it("gives up on one word that is wider than the room", () => {
    expect(buildWrappedLines("replicate-everywhere", 50, measureWidth)).toBeUndefined();
  });

  it("gives up when there is no room", () => {
    expect(buildWrappedLines("a", 0, measureWidth)).toBeUndefined();
  });
});

describe("buildStraightRuns", () => {
  it("lists the longest straight run first", () => {
    const path: Point[] = [
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      { x: 24, y: 200 },
      { x: 90, y: 200 },
    ];

    expect(buildStraightRuns(path).map((run) => run.length)).toEqual([200, 66, 24]);
    expect(buildStraightRuns(path).map((run) => run.axis)).toEqual([
      "vertical",
      "horizontal",
      "horizontal",
    ]);
  });
});

describe("buildStraightRuns, for a line drawn with stubs", () => {
  it("joins segments on one line into one run", () => {
    const path: Point[] = [
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      { x: 68, y: 0 },
      { x: 92, y: 0 },
    ];

    expect(buildStraightRuns(path).map((run) => run.length)).toEqual([92]);
  });
});

describe("isSegmentTouchingBox", () => {
  const box = { minX: 10, maxX: 20, minY: 10, maxY: 20 };

  it("sees a segment that crosses the box", () => {
    expect(isSegmentTouchingBox({ x: 0, y: 15 }, { x: 30, y: 15 }, box)).toBe(true);
  });

  it("sees a segment that ends inside it", () => {
    expect(isSegmentTouchingBox({ x: 0, y: 15 }, { x: 15, y: 15 }, box)).toBe(true);
  });

  it("passes a segment beside it and a segment that stops short", () => {
    expect(isSegmentTouchingBox({ x: 0, y: 40 }, { x: 30, y: 40 }, box)).toBe(false);
    expect(isSegmentTouchingBox({ x: 0, y: 15 }, { x: 5, y: 15 }, box)).toBe(false);
  });
});

describe("a label beside its own line", () => {
  it("sits above a horizontal run and never across the line", () => {
    const placement = placeOne(request(horizontalPath(300), "store the post"));
    const row = placement.clear?.[0];
    if (!row) throw new Error("a label with room should be placed");

    expect(getRowBox(row).maxY).toBe(100 - metrics.gap);
    expect(row.centre.x).toBe(250);
    expect(row.lines).toEqual(["store the post"]);
  });

  it("sits to the right of a vertical run, with its near edge a gap from the line", () => {
    const placement = placeOne(request(verticalPath(300), "read the timeline"));
    const row = placement.clear?.[0];
    if (!row) throw new Error("a label with room should be placed");

    expect(getRowBox(row).minX).toBe(100 + metrics.gap);
    expect(row.centre.y).toBe(250);
  });

  it("goes below when the spot above has another line across it", () => {
    const crossing: Point[] = [
      { x: 250, y: 60 },
      { x: 250, y: 98 },
    ];
    const placement = placeOne(request(horizontalPath(300), "store the post"), {
      lines: [horizontalPath(300), crossing],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the spot below should be clear");

    expect(getRowBox(row).minY).toBe(100 + metrics.gap);
  });

  it("is not placed when every spot has a line across it, and keeps the first spot to show on hover", () => {
    const above: Point[] = [
      { x: 250, y: 60 },
      { x: 250, y: 98 },
    ];
    const below: Point[] = [
      { x: 250, y: 102 },
      { x: 250, y: 140 },
    ];
    const placement = placeOne(request(horizontalPath(300), "store the post"), {
      lines: [horizontalPath(300), above, below],
    });

    expect(placement.clear).toBeUndefined();
    expect(placement.relaxed).toHaveLength(1);
  });

  it("keeps off a card", () => {
    const placement = placeOne(request(verticalPath(300), "read the timeline"), {
      cards: [{ minX: 110, maxX: 400, minY: 200, maxY: 300 }],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the left side should be clear");

    expect(getRowBox(row).maxX).toBe(100 - metrics.gap);
  });
});

describe("a label on a line that runs under a card", () => {
  it("is centred on the part that no card covers", () => {
    const placement = placeOne(request(horizontalPath(200), "store the post"), {
      cards: [{ minX: 0, maxX: 140, minY: 50, maxY: 150 }],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the free part is wide enough");

    expect(row.centre.x).toBe(220);
  });

  it("is not placed when the free part is too short", () => {
    const placement = placeOne(request(horizontalPath(200), "store the post"), {
      cards: [{ minX: 0, maxX: 260, minY: 50, maxY: 150 }],
    });

    expect(placement.clear).toBeUndefined();
  });
});

describe("a label on a short edge", () => {
  it("wraps onto two lines and stays inside the run", () => {
    const placement = placeOne(request(horizontalPath(92), "fetch line items"));
    const row = placement.clear?.[0];
    if (!row) throw new Error("two lines should fit in 92 pixels");

    expect(row.lines).toHaveLength(2);
    expect(row.width).toBeLessThanOrEqual(92);
  });

  it("is not placed when two lines are still wider than the run and its spill", () => {
    const placement = placeOne(request(horizontalPath(30), "fetch line items"));

    expect(placement.clear).toBeUndefined();
    expect(placement.relaxed[0]?.lines.length).toBeGreaterThan(0);
  });

  it("uses the longer run of an elbow, not a stub", () => {
    const elbow: Point[] = [
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      { x: 24, y: 300 },
      { x: 48, y: 300 },
    ];
    const placement = placeOne(request(elbow, "fetch line items"));
    const row = placement.clear?.[0];
    if (!row) throw new Error("the long vertical run should hold the label");

    expect(getRowBox(row).minX).toBe(24 + metrics.gap);
  });
});

describe("two labels on one edge", () => {
  it("stack above the line without touching each other", () => {
    const placement = placeOne(request(horizontalPath(400), "every read and every write", "+70ms"));
    const [first, second] = placement.clear ?? [];
    if (!first || !second) throw new Error("both rows should be placed");

    expect(getRowBox(first).maxY).toBeLessThanOrEqual(getRowBox(second).minY);
    expect(getRowBox(second).maxY).toBe(100 - metrics.gap);
  });

  it("stack beside a vertical line", () => {
    const placement = placeOne(request(verticalPath(400), "fan out to followers", "+70ms"));
    const [first, second] = placement.clear ?? [];
    if (!first || !second) throw new Error("both rows should be placed");

    expect(getRowBox(first).maxY).toBeLessThanOrEqual(getRowBox(second).minY);
    expect(getRowBox(first).minX).toBe(100 + metrics.gap);
    expect(getRowBox(second).minX).toBe(100 + metrics.gap);
  });
});

describe("labels on different edges", () => {
  it("do not cover each other", () => {
    const placements = buildEdgeLabelPlacements(
      [
        {
          edgeId: "first",
          rows: [{ key: "label", text: "store the post" }],
          path: horizontalPath(300),
        },
        {
          edgeId: "second",
          rows: [{ key: "label", text: "store the post" }],
          path: [
            { x: 120, y: 100 + 2 },
            { x: 420, y: 102 },
          ],
        },
      ],
      { lines: [], cards: [], boxes: [], hidden: [] },
      metrics,
    );
    const first = placements.get("first")?.clear?.[0];
    const second = placements.get("second")?.clear?.[0];
    if (!first || !second) throw new Error("both should be placed");

    const left = getRowBox(first);
    const right = getRowBox(second);
    const isOverlapping =
      left.minX < right.maxX &&
      left.maxX > right.minX &&
      left.minY < right.maxY &&
      left.maxY > right.minY;

    expect(isOverlapping).toBe(false);
  });
});

describe("a label that runs a little past its run", () => {
  const leftCard = { minX: 0, maxX: 100, minY: 50, maxY: 150 };
  const rightCard = { minX: 170, maxX: 300, minY: 50, maxY: 150 };

  it("takes two lines on a run that is shorter than they are, by the spill at each end", () => {
    const placement = placeOne(request(horizontalPath(70), "fetch line items"), {
      cards: [leftCard, rightCard],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the spill should make room for two lines");

    expect(row.lines).toHaveLength(2);
    expect(row.width).toBeGreaterThan(70);
    expect(row.width).toBeLessThanOrEqual(70 + metrics.spillWidth * 2);
  });

  it("stays within the spill of each card and goes no further onto it", () => {
    const placement = placeOne(request(horizontalPath(70), "fetch line items"), {
      cards: [leftCard, rightCard],
    });
    const box = getRowBox(
      placement.clear?.[0] ?? { key: "", lines: [], centre: { x: 0, y: 0 }, width: 0, height: 0 },
    );

    expect(box.minX).toBeGreaterThanOrEqual(leftCard.maxX - metrics.spillWidth);
    expect(box.maxX).toBeLessThanOrEqual(rightCard.minX + metrics.spillWidth);
  });

  it("is not placed on a card by more than the spill", () => {
    const placement = placeOne(
      request(horizontalPath(70), "fetch line items"),
      { cards: [leftCard, rightCard] },
      { ...metrics, spillWidth: 3 },
    );

    expect(placement.clear).toBeUndefined();
  });

  it("never runs onto a mark, whatever the spill", () => {
    const placement = placeOne(request(horizontalPath(70), "fetch line items"), {
      cards: [leftCard],
      boxes: [
        { minX: 168, maxX: 190, minY: 60, maxY: 82 },
        { minX: 168, maxX: 190, minY: 118, maxY: 140 },
      ],
    });

    expect(placement.clear).toBeUndefined();
  });
});

describe("a label on a run with a mark disc on it", () => {
  const disc = { minX: 124, maxX: 146, minY: 89, maxY: 111 };

  it("sits clear of the disc, by the disc radius and the mark gap from the line", () => {
    const placement = placeOne(request(horizontalPath(90), "fetch line items"), { boxes: [disc] });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the plate should lift above the disc");

    expect(getRowBox(row).maxY).toBe(100 - 11 - metrics.markGap);
  });

  it("shows two lines on a short edge whose disc sits in the middle, where it was an icon", () => {
    const placement = placeOne(request(horizontalPath(92), "fetch line items"), {
      cards: [{ minX: 0, maxX: 100, minY: 50, maxY: 150 }],
      boxes: [{ ...disc, minX: 135, maxX: 157 }],
    });

    expect(placement.clear?.[0]?.lines).toHaveLength(2);
    expect(placement.icon).toBeUndefined();
  });

  it("keeps the plain gap where no disc sits on the run", () => {
    const placement = placeOne(request(horizontalPath(200), "store the post"), {
      boxes: [{ minX: 124, maxX: 146, minY: 20, maxY: 42 }],
    });

    expect(
      getRowBox(
        placement.clear?.[0] ?? { key: "", lines: [], centre: { x: 0, y: 0 }, width: 0, height: 0 },
      ).maxY,
    ).toBe(100 - metrics.gap);
  });
});

describe("a label that does not fit", () => {
  const longLabel = "write the order and reserve the stock";

  it("becomes an icon on its own line", () => {
    const placement = placeOne(request(horizontalPath(90), longLabel));

    expect(placement.clear).toBeUndefined();
    expect(placement.icon?.centre.y).toBe(100);
    expect(placement.icon?.centre.x).toBeGreaterThan(100);
    expect(placement.icon?.centre.x).toBeLessThan(190);
    expect(placement.icon?.radius).toBe(metrics.iconRadius);
  });

  it("keeps its words for a selection, at the first spot", () => {
    const placement = placeOne(request(horizontalPath(90), longLabel));

    expect(placement.relaxed[0]?.lines.join(" ")).toBe(longLabel);
  });

  it("has no icon when its words fit", () => {
    expect(placeOne(request(horizontalPath(300), "read the feed")).icon).toBeUndefined();
  });

  it("moves along the line to clear a mark in the middle", () => {
    const mark = { minX: 134, maxX: 156, minY: 89, maxY: 111 };
    const placement = placeOne(request(horizontalPath(90), longLabel), { boxes: [mark] });
    const icon = placement.icon;
    if (!icon) throw new Error("the line has room beside the mark");

    expect(icon.centre.x + icon.radius).toBeLessThanOrEqual(mark.minX);
  });

  it("keeps off a card", () => {
    const card = { minX: 0, maxX: 108, minY: 50, maxY: 150 };
    const placement = placeOne(request(horizontalPath(90), longLabel), { cards: [card] });

    expect((placement.icon?.centre.x ?? 0) - metrics.iconRadius).toBeGreaterThanOrEqual(card.maxX);
  });

  it("keeps off another edge's line", () => {
    const crossing: Point[] = [
      { x: 145, y: 0 },
      { x: 145, y: 200 },
    ];
    const own = request(horizontalPath(90), longLabel);
    const placement = placeOne(own, { lines: [own.path, crossing] });
    const icon = placement.icon;
    if (!icon) throw new Error("there is room either side of the crossing");

    expect(Math.abs(icon.centre.x - 145)).toBeGreaterThan(icon.radius);
  });

  it("has no icon when the line is too short for the disc", () => {
    const placement = placeOne(request(horizontalPath(12), longLabel));

    expect(placement.icon).toBeUndefined();
    expect(placement.relaxed.length).toBeGreaterThan(0);
  });

  it("takes the spot of its own line on a vertical run", () => {
    const placement = placeOne(request(verticalPath(90), `${longLabel} for the whole basket`));

    expect(placement.icon?.centre.x).toBe(100);
  });
});

describe("findEdgeLabelIconAt", () => {
  const icons = new Map([["edge", { centre: { x: 100, y: 100 }, radius: 10 }]]);

  it("names the edge whose icon the point is on", () => {
    expect(findEdgeLabelIconAt({ x: 105, y: 100 }, icons)).toBe("edge");
  });

  it("names nothing beside the icon, or where there are none", () => {
    expect(findEdgeLabelIconAt({ x: 115, y: 100 }, icons)).toBeUndefined();
    expect(findEdgeLabelIconAt({ x: 100, y: 100 }, undefined)).toBeUndefined();
  });
});

describe("a label near a part of the screen that something else covers", () => {
  const coverBelow = { minX: 0, maxX: 1000, minY: 112, maxY: 400 };
  const cardAbove = { minX: 100, maxX: 500, minY: 40, maxY: 88 };

  it("does not put the plate under the cover", () => {
    const placement = placeOne(request(horizontalPath(300), "store the post"), {
      cards: [cardAbove],
      hidden: [coverBelow],
    });

    expect(placement.clear).toBeUndefined();
  });

  it("puts the icon on the line, above the cover", () => {
    const placement = placeOne(request(horizontalPath(300), "store the post"), {
      cards: [cardAbove],
      hidden: [coverBelow],
    });
    if (!placement.icon) throw new Error("the label should become an icon");

    expect(getIconBox(placement.icon).maxY).toBeLessThanOrEqual(coverBelow.minY);
  });

  it("takes the other side of the line when the cover is on the first", () => {
    const placement = placeOne(request(horizontalPath(300), "store the post"), {
      hidden: [{ minX: 0, maxX: 1000, minY: 0, maxY: 90 }],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the plate should sit below the line");

    expect(row.centre.y).toBeGreaterThan(100);
  });
});

describe("a label whose badge slot the screen does not show", () => {
  const longVerticalPath = verticalPath(400);
  const slotAtFoot = { centre: { x: 100, y: 450 } };
  const labelAtFoot = {
    ...request(longVerticalPath, "record the sale"),
    slot: slotAtFoot,
  };

  it("stays hidden when the cover is over the slot, and does not move to the middle of the run", () => {
    const placement = placeOne(labelAtFoot, {
      hidden: [{ minX: 0, maxX: 1000, minY: 400, maxY: 800 }],
    });

    expect(placement.clear).toBeUndefined();
    expect(placement.icon).toBeUndefined();
  });

  it("stays hidden when the slot is outside the screen", () => {
    const placement = placeOne(labelAtFoot, {
      viewport: { minX: 0, maxX: 1000, minY: 0, maxY: 400 },
    });

    expect(placement.clear).toBeUndefined();
    expect(placement.icon).toBeUndefined();
  });

  it("shows when the slot is seen", () => {
    const placement = placeOne(labelAtFoot, {
      hidden: [{ minX: 0, maxX: 1000, minY: 600, maxY: 800 }],
      viewport: { minX: 0, maxX: 1000, minY: 0, maxY: 800 },
    });

    expect(placement.clear?.[0]?.centre.y).toBeCloseTo(450);
  });

  it("still moves to the middle of the run when a card is over the slot", () => {
    const placement = placeOne(labelAtFoot, {
      cards: [{ minX: 40, maxX: 160, minY: 430, maxY: 600 }],
    });

    expect(placement.clear).toBeDefined();
  });
});

describe("a label beside a short vertical run", () => {
  const cardAbove = { minX: 0, maxX: 200, minY: 0, maxY: 100 };
  const cardBelow = { minX: 0, maxX: 200, minY: 160, maxY: 260 };

  it("shows its text on a run of 60, as one line the height of the run allows", () => {
    const placement = placeOne(request(verticalPath(60), "read the session"), {
      cards: [cardAbove, cardBelow],
    });

    expect(placement.clear?.[0]?.lines).toEqual(["read the session"]);
    expect(placement.icon).toBeUndefined();
  });

  it("wraps a long label onto two lines, within the reveal width", () => {
    const placement = placeOne(request(verticalPath(60), "read the session from the cache"), {
      cards: [cardAbove, cardBelow],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the label should be placed");

    expect(row.lines).toHaveLength(2);
    expect(row.width).toBeLessThanOrEqual(metrics.relaxedWidth);
  });

  it("takes two narrower lines when the wide plate has no room on either side of the line", () => {
    const placement = placeOne(request(verticalPath(300), "read the session"), {
      cards: [
        { minX: 190, maxX: 400, minY: 0, maxY: 500 },
        { minX: -300, maxX: 10, minY: 0, maxY: 500 },
      ],
    });
    const row = placement.clear?.[0];
    if (!row) throw new Error("the narrow plate should fit beside the line");

    expect(row.lines).toHaveLength(2);
    expect(getRowBox(row).maxX).toBeLessThan(190);
  });

  it("is not placed when the height of its rows is more than the run and its spill", () => {
    const placement = placeOne(request(verticalPath(10), "fan out to followers", "+70ms"));

    expect(placement.clear).toBeUndefined();
  });
});

describe("a label at the spot where its edge's first badge goes", () => {
  const badgeAt = (x: number, y: number) => ({
    minX: x - 10,
    maxX: x + 10,
    minY: y - 10,
    maxY: y + 10,
  });
  const slotWithBadge = (badge: ReturnType<typeof badgeAt>) => ({
    centre: { x: (badge.minX + badge.maxX) / 2, y: (badge.minY + badge.maxY) / 2 },
    badge,
  });
  const getBox = (row: { centre: Point; width: number; height: number }) => ({
    minX: row.centre.x - row.width / 2,
    maxX: row.centre.x + row.width / 2,
    minY: row.centre.y - row.height / 2,
    maxY: row.centre.y + row.height / 2,
  });

  it("sits centred on a vertical line just above its badge, not at the middle of the run", () => {
    const badge = badgeAt(100, 350);
    const placement = placeOne(
      { ...request(verticalPath(300), "queue the receipt"), slot: slotWithBadge(badge) },
      { boxes: [badge] },
    );
    const row = placement.clear?.[0];

    expect(row?.centre.x).toBe(100);
    expect(getBox(row ?? { centre: { x: 0, y: 0 }, width: 0, height: 0 }).maxY).toBeCloseTo(
      badge.minY - metrics.markGap,
    );
  });

  it("sits centred on the slot of a vertical line when no badge is drawn there", () => {
    const slot = { centre: { x: 100, y: 350 } };
    const placement = placeOne({ ...request(verticalPath(300), "store the post"), slot });

    expect(placement.clear?.[0]?.centre).toEqual(slot.centre);
  });

  it("sits just above the slot of a horizontal line when no badge is drawn there", () => {
    const slot = { centre: { x: 200, y: 100 } };
    const placement = placeOne({ ...request(horizontalPath(300), "store the post"), slot });
    const row = placement.clear?.[0];

    expect(row?.centre.x).toBe(200);
    expect(getBox(row ?? { centre: { x: 0, y: 0 }, width: 0, height: 0 }).maxY).toBeCloseTo(
      100 - metrics.gap,
    );
  });

  it("goes beside a vertical line when another line crosses the spot above its badge", () => {
    const path = verticalPath(300);
    const badge = badgeAt(100, 350);
    const crossing = [
      { x: 60, y: 330 },
      { x: 95, y: 330 },
    ];
    const placement = placeOne(
      { ...request(path, "queue the receipt"), slot: slotWithBadge(badge) },
      { lines: [path, crossing], boxes: [badge] },
    );
    const box = getBox(placement.clear?.[0] ?? { centre: { x: 0, y: 0 }, width: 0, height: 0 });

    expect(box.minX).toBeGreaterThan(100);
    expect(box.maxY).toBeCloseTo(badge.minY - metrics.markGap);
  });

  it("covers only its own run above the badge, never a turn of its line", () => {
    const path = [
      { x: 300, y: 300 },
      { x: 100, y: 300 },
      { x: 100, y: 400 },
    ];
    const badge = badgeAt(100, 320);
    const placement = placeOne(
      { ...request(path, "queue the receipt"), slot: slotWithBadge(badge) },
      { boxes: [badge] },
    );
    const box = getBox(placement.clear?.[0] ?? { centre: { x: 0, y: 0 }, width: 0, height: 0 });

    expect(box.maxX).toBeLessThan(100);
  });

  it("goes below a horizontal line's badge when a card is above it", () => {
    const badge = badgeAt(200, 100);
    // Above, the plate would overlap the card by less than the spill.
    const card = { minX: 150, maxX: 260, minY: 0, maxY: 75 };
    const placement = placeOne(
      { ...request(horizontalPath(300), "record the sale"), slot: slotWithBadge(badge) },
      {
        cards: [card],
        boxes: [badge],
      },
    );
    const row = placement.clear?.[0];

    expect(row?.centre.x).toBe(200);
    expect(row?.centre.y).toBeGreaterThan(100);
  });

  it("slides along a horizontal line until one end is over the badge when both sides are taken", () => {
    const badge = badgeAt(200, 100);
    const card = { minX: 205, maxX: 400, minY: 0, maxY: 85 };
    const below = { minX: 0, maxX: 1000, minY: 105, maxY: 1000 };
    const placement = placeOne(
      { ...request(horizontalPath(300), "record the sale"), slot: slotWithBadge(badge) },
      {
        cards: [card],
        boxes: [badge],
        hidden: [below],
      },
    );
    const box = getBox(placement.clear?.[0] ?? { centre: { x: 0, y: 0 }, width: 0, height: 0 });

    expect(box.maxX).toBeCloseTo(200);
    expect(box.maxY).toBeLessThan(100);
  });
});

describe("a label on a run made of several segments in a row", () => {
  it("still sits centred on its badge slot", () => {
    const path = [
      { x: 100, y: 100 },
      { x: 100, y: 200 },
      { x: 100, y: 300 },
      { x: 100, y: 400 },
    ];
    const slot = { centre: { x: 100, y: 310 } };
    const placement = placeOne({ ...request(path, "read the session"), slot });

    expect(placement.clear?.[0]?.centre).toEqual(slot.centre);
  });
});
