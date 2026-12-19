import type { ScreenRect } from "./picking";
import type { Point } from "./projection";

/**
 * Where the words on an edge go, in screen pixels. Placement §12 of `docs/reference/UI.md` is the rule.
 *
 * Pure and given its text sizes, so a test places labels without a font and the renderer
 * stays a thin reader of the answer.
 */

export interface EdgeLabelRow {
  key: string;
  text: string;
}

export interface EdgeLabelRequest {
  edgeId: string;
  rows: readonly EdgeLabelRow[];
  /** The drawn line, projected to the screen. */
  path: readonly Point[];
  /** Where the edge's first badge goes. The label sits there. */
  slot?: BadgeSlot;
}

export interface BadgeSlot {
  centre: Point;
  /** The badge drawn in the slot. Without one, the label goes on the slot itself. */
  badge?: ScreenRect;
}

export interface PlacedEdgeLabelRow {
  key: string;
  /** One or two lines. */
  lines: string[];
  centre: Point;
  width: number;
  height: number;
}

/** A disc on the line that stands for a label that does not fit beside it. */
export interface EdgeLabelIcon {
  centre: Point;
  radius: number;
}

/** An icon in world space, which is where the pointer is tested against it. */
export type EdgeLabelIconSpot = EdgeLabelIcon;

export interface EdgeLabelPlacement {
  /** Beside the line with nothing under it. Absent when no spot is clear. */
  clear: PlacedEdgeLabelRow[] | undefined;
  /** On the line, where the label does not fit. Absent when `clear` is there, or no spot is free. */
  icon: EdgeLabelIcon | undefined;
  /** The first spot, whatever is there. What a selection shows. */
  relaxed: PlacedEdgeLabelRow[];
}

export interface EdgeLabelMetrics {
  getTextWidth: (text: string) => number;
  lineHeight: number;
  padding: { x: number; y: number };
  /** From the line to the near edge of the plate. */
  gap: number;
  /** From the rim of a mark that sits on the run to the near edge of the plate. */
  markGap: number;
  /** From one plate to the next. */
  rowGap: number;
  /** The widest a label may grow when it is shown whatever is under it. */
  relaxedWidth: number;
  /** How far a plate may run past the free part of its run, onto the edge of a card. */
  spillWidth: number;
  iconRadius: number;
}

export interface EdgeLabelObstacles {
  /** Every edge's line, own included. */
  lines: readonly (readonly Point[])[];
  /** Cards. A plate may overlap the outer `spillWidth` of one and no more. */
  cards: readonly ScreenRect[];
  /** Edge badges and card footers. A plate or an icon never overlaps one. */
  boxes: readonly ScreenRect[];
  /** Parts of the screen that something else covers, like the bottom panel. Nothing goes there. */
  hidden: readonly ScreenRect[];
  /** The part of the screen that shows the board. A label whose slot is outside it stays hidden. */
  viewport?: ScreenRect;
}

interface StraightRun {
  from: Point;
  to: Point;
  length: number;
  axis: "horizontal" | "vertical";
}

/** The pixels a plate keeps clear of a line, so a plate that grazes one counts as touching it. */
const CLEARANCE_PX = 1;

const MAXIMUM_LINES = 2;

const buildSegments = (line: readonly Point[]): { from: Point; to: Point }[] =>
  line.slice(1).flatMap((to, index) => {
    const from = line[index];

    return from === undefined ? [] : [{ from, to }];
  });

const buildRun = (from: Point, to: Point): StraightRun => {
  const across = Math.abs(to.x - from.x);
  const down = Math.abs(to.y - from.y);

  return {
    from,
    to,
    length: Math.max(across, down),
    axis: across >= down ? "horizontal" : "vertical",
  };
};

/** Segments that lie on one line count as one run: the stubs of an edge are part of its line. */
export const buildStraightRuns = (path: readonly Point[]): StraightRun[] => {
  const runs: StraightRun[] = [];

  for (const { from, to } of buildSegments(path)) {
    const previous = runs[runs.length - 1];
    const next = buildRun(from, to);
    const isOnPreviousLine =
      previous !== undefined &&
      previous.axis === next.axis &&
      Math.abs(next.axis === "horizontal" ? from.y - previous.from.y : from.x - previous.from.x) <
        0.5;

    if (isOnPreviousLine) runs[runs.length - 1] = buildRun(previous.from, to);
    else runs.push(next);
  }

  return runs.filter((run) => run.length > 0).sort((left, right) => right.length - left.length);
};

/**
 * The longest part of a run that no box covers. A card hides the ends of a line that runs
 * under its replica stack, and a label that stood there would be cut off.
 */
const buildFreePart = (run: StraightRun, boxes: readonly ScreenRect[]): StraightRun => {
  const alongKey = run.axis === "horizontal" ? "x" : "y";
  const acrossKey = run.axis === "horizontal" ? "y" : "x";
  const start = Math.min(run.from[alongKey], run.to[alongKey]);
  const end = Math.max(run.from[alongKey], run.to[alongKey]);
  const across = run.from[acrossKey];

  const covered = boxes
    .map((box) =>
      run.axis === "horizontal"
        ? { low: box.minX, high: box.maxX, crossLow: box.minY, crossHigh: box.maxY }
        : { low: box.minY, high: box.maxY, crossLow: box.minX, crossHigh: box.maxX },
    )
    .filter((interval) => interval.crossLow < across && across < interval.crossHigh)
    .sort((left, right) => left.low - right.low);

  const { freeParts, cursor } = covered.reduce(
    (state, interval) => ({
      freeParts:
        interval.low > state.cursor
          ? [...state.freeParts, { low: state.cursor, high: Math.min(interval.low, end) }]
          : state.freeParts,
      cursor: Math.max(state.cursor, interval.high),
    }),
    { freeParts: [] as { low: number; high: number }[], cursor: start },
  );
  const allParts = cursor < end ? [...freeParts, { low: cursor, high: end }] : freeParts;

  const longest = [...allParts].sort(
    (left, right) => right.high - right.low - (left.high - left.low),
  )[0];
  if (longest === undefined) return { ...run, length: 0 };

  const buildPoint = (along: number): Point =>
    run.axis === "horizontal" ? { x: along, y: across } : { x: across, y: along };

  return buildRun(buildPoint(longest.low), buildPoint(longest.high));
};

/** Every way to break the words into `lineCount` lines, in order. */
const buildLineSplits = (words: readonly string[], lineCount: number): string[][] =>
  lineCount === 1
    ? [[words.join(" ")]]
    : Array.from({ length: words.length - 1 }, (_, index) => index + 1).flatMap((cut) =>
        buildLineSplits(words.slice(cut), lineCount - 1).map((rest) => [
          words.slice(0, cut).join(" "),
          ...rest,
        ]),
      );

/**
 * The fewest lines that fit, up to `MAXIMUM_LINES`, and of those the one whose widest line is
 * shortest. Absent when the text cannot fit `maximumWidth` in that many.
 */
export const buildWrappedLines = (
  text: string,
  maximumWidth: number,
  getTextWidth: (text: string) => number,
): string[] | undefined => {
  if (maximumWidth <= 0) return undefined;

  const words = text.split(/\s+/).filter((word) => word !== "");
  const fittingSplits = Array.from({ length: MAXIMUM_LINES }, (_, index) => index + 1).map(
    (lineCount) =>
      buildLineSplits(words, lineCount)
        .map((lines) => ({ lines, widest: Math.max(...lines.map(getTextWidth)) }))
        .filter((split) => split.widest <= maximumWidth),
  );
  const fewestLines = fittingSplits.find((splits) => splits.length > 0);

  return fewestLines?.sort((left, right) => left.widest - right.widest)[0]?.lines;
};

const buildRowSizes = (
  rows: readonly EdgeLabelRow[],
  maximumTextWidth: number,
  metrics: EdgeLabelMetrics,
): { key: string; lines: string[]; width: number; height: number }[] | undefined => {
  const sizes: { key: string; lines: string[]; width: number; height: number }[] = [];

  for (const { key, text } of rows) {
    const lines = buildWrappedLines(text, maximumTextWidth, metrics.getTextWidth);
    if (lines === undefined) return undefined;

    sizes.push({
      key,
      lines,
      width: Math.max(...lines.map(metrics.getTextWidth)) + metrics.padding.x * 2,
      height: lines.length * metrics.lineHeight + metrics.padding.y * 2,
    });
  }

  return sizes;
};

type LabelPosition = "above" | "below" | "right" | "left";

const buildRowsBeside = (
  run: StraightRun,
  side: LabelPosition,
  sizes: { key: string; lines: string[]; width: number; height: number }[],
  metrics: EdgeLabelMetrics,
): PlacedEdgeLabelRow[] => {
  const blockHeight =
    sizes.reduce((total, size) => total + size.height, 0) + metrics.rowGap * (sizes.length - 1);
  const middle = { x: (run.from.x + run.to.x) / 2, y: (run.from.y + run.to.y) / 2 };
  const blockTop =
    side === "above"
      ? middle.y - metrics.gap - blockHeight
      : side === "below"
        ? middle.y + metrics.gap
        : middle.y - blockHeight / 2;

  return sizes.map((size, index) => {
    const rowTop =
      blockTop +
      sizes.slice(0, index).reduce((total, previous) => total + previous.height, 0) +
      metrics.rowGap * index;
    const centreX =
      side === "right"
        ? middle.x + metrics.gap + size.width / 2
        : side === "left"
          ? middle.x - metrics.gap - size.width / 2
          : middle.x;

    return { ...size, centre: { x: centreX, y: rowTop + size.height / 2 } };
  });
};

export const getRowBox = (row: PlacedEdgeLabelRow): ScreenRect => ({
  minX: row.centre.x - row.width / 2,
  maxX: row.centre.x + row.width / 2,
  minY: row.centre.y - row.height / 2,
  maxY: row.centre.y + row.height / 2,
});

/** Liang–Barsky: whether the segment passes through the box. */
export const isSegmentTouchingBox = (from: Point, to: Point, box: ScreenRect): boolean => {
  const minX = box.minX - CLEARANCE_PX;
  const maxX = box.maxX + CLEARANCE_PX;
  const minY = box.minY - CLEARANCE_PX;
  const maxY = box.maxY + CLEARANCE_PX;
  const deltaX = to.x - from.x;
  const deltaY = to.y - from.y;
  const edges = [
    { direction: -deltaX, distance: from.x - minX },
    { direction: deltaX, distance: maxX - from.x },
    { direction: -deltaY, distance: from.y - minY },
    { direction: deltaY, distance: maxY - from.y },
  ];

  const clip = edges.reduce(
    (state, { direction, distance }) => {
      if (direction === 0) return distance < 0 ? { ...state, isOutside: true } : state;

      const fraction = distance / direction;

      return direction < 0
        ? { ...state, entering: Math.max(state.entering, fraction) }
        : { ...state, leaving: Math.min(state.leaving, fraction) };
    },
    { entering: 0, leaving: 1, isOutside: false },
  );

  return !clip.isOutside && clip.entering <= clip.leaving;
};

const isBoxOverlapping = (left: ScreenRect, right: ScreenRect): boolean =>
  left.minX < right.maxX &&
  left.maxX > right.minX &&
  left.minY < right.maxY &&
  left.maxY > right.minY;

const buildInsetBox = (box: ScreenRect, inset: number): ScreenRect => ({
  minX: box.minX + inset,
  maxX: box.maxX - inset,
  minY: box.minY + inset,
  maxY: box.maxY - inset,
});

const isPointInBox = (point: Point, box: ScreenRect): boolean =>
  point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY;

const isClear = (
  rows: readonly PlacedEdgeLabelRow[],
  obstacles: EdgeLabelObstacles,
  spillWidth: number,
): boolean =>
  rows.every((row) => {
    const box = getRowBox(row);

    return (
      !obstacles.cards.some((card) => isBoxOverlapping(box, buildInsetBox(card, spillWidth))) &&
      !obstacles.boxes.some((obstacle) => isBoxOverlapping(box, obstacle)) &&
      !obstacles.hidden.some((covered) => isBoxOverlapping(box, covered)) &&
      !obstacles.lines.some((line) =>
        buildSegments(line).some(({ from, to }) => isSegmentTouchingBox(from, to, box)),
      )
    );
  });

interface SlotCandidate {
  rows: PlacedEdgeLabelRow[];
  /** The plate covers its own run at the slot, and nothing else of its line. */
  isOnRun: boolean;
}

/**
 * A plate at the slot where the first badge goes. On an empty slot it goes on the slot, and
 * beside a badge in it. Along a horizontal run it is above the slot, then below it, centred
 * and then slid so that one end is over the slot. On a vertical run it is centred on the line,
 * then on its right and then on its left.
 */
const buildRowsAtSlot = (
  run: StraightRun,
  { centre, badge }: BadgeSlot,
  sizes: { key: string; lines: string[]; width: number; height: number }[],
  metrics: EdgeLabelMetrics,
): SlotCandidate[] => {
  const radius = badge ? (badge.maxY - badge.minY) / 2 : 0;
  const buildRunAt = (point: Point): StraightRun => ({ ...run, from: point, to: point });

  if (run.axis === "horizontal") {
    const besideSlot = { ...metrics, gap: Math.max(metrics.gap, radius + metrics.markGap) };
    const halfWidth = Math.max(...sizes.map((size) => size.width)) / 2;
    const slides = [0, -halfWidth, halfWidth];
    return slides.flatMap((slide) =>
      (["above", "below"] as const).map((side) => ({
        rows: buildRowsBeside(
          buildRunAt({ x: centre.x + slide, y: centre.y }),
          side,
          sizes,
          besideSlot,
        ),
        isOnRun: false,
      })),
    );
  }

  const blockHeight =
    sizes.reduce((total, size) => total + size.height, 0) + metrics.rowGap * (sizes.length - 1);
  const onLine = badge
    ? buildRowsBeside(buildRunAt({ x: centre.x, y: badge.minY }), "above", sizes, {
        ...metrics,
        gap: metrics.markGap,
      })
    : buildRowsBeside(buildRunAt({ x: centre.x, y: centre.y + blockHeight / 2 }), "above", sizes, {
        ...metrics,
        gap: 0,
      });
  const offset = radius + metrics.markGap + blockHeight / 2;
  const besideHeights = badge ? [centre.y - offset, centre.y + offset] : [centre.y];
  const besideLine = besideHeights.flatMap((y) =>
    (["right", "left"] as const).map((side) => ({
      rows: buildRowsBeside(buildRunAt({ x: centre.x, y }), side, sizes, metrics),
      isOnRun: false,
    })),
  );

  return [{ rows: onLine, isOnRun: true }, ...besideLine];
};

/**
 * A line's segments, less the straight run that holds the point, each as a line of its own. A
 * run can be several segments in a row, because a stub adds a point where the line does not turn.
 */
const buildLinesOffRun = (path: readonly Point[], point: Point): Point[][] => {
  const run = buildStraightRuns(path).find((candidate) => isOnRun(candidate, point));

  return buildSegments(path)
    .filter(({ from, to }) => !(run && isOnRun(run, from) && isOnRun(run, to)))
    .map(({ from, to }) => [from, to]);
};

const isOnRun = (run: StraightRun, point: Point): boolean => {
  const [along, across] = run.axis === "horizontal" ? (["x", "y"] as const) : (["y", "x"] as const);
  const low = Math.min(run.from[along], run.to[along]);
  const high = Math.max(run.from[along], run.to[along]);

  return (
    Math.abs(point[across] - run.from[across]) < 1 && point[along] >= low && point[along] <= high
  );
};

/** Along a run, from its middle outward, as fractions of the part where a disc can be centred. */
const ICON_POSITIONS = [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95];

/**
 * The first spot on the line where a disc is clear of every card, mark, plate and other line.
 * Its own line runs through it, as it does through every mark on an edge.
 */
const findIconSpot = (
  runs: readonly StraightRun[],
  ownPath: readonly Point[],
  obstacles: EdgeLabelObstacles,
  placedBoxes: readonly ScreenRect[],
  radius: number,
): EdgeLabelIcon | undefined => {
  const otherLines = obstacles.lines.filter((line) => line !== ownPath);
  const blocking = [...obstacles.cards, ...obstacles.boxes, ...obstacles.hidden, ...placedBoxes];

  return runs
    .flatMap((run) => {
      const alongKey = run.axis === "horizontal" ? "x" : "y";
      const acrossKey = run.axis === "horizontal" ? "y" : "x";
      const first = Math.min(run.from[alongKey], run.to[alongKey]) + radius;
      const last = Math.max(run.from[alongKey], run.to[alongKey]) - radius;
      if (last < first) return [];

      return ICON_POSITIONS.map((fraction): EdgeLabelIcon => {
        const along = first + (last - first) * fraction;

        return {
          centre:
            run.axis === "horizontal"
              ? { x: along, y: run.from[acrossKey] }
              : { x: run.from[acrossKey], y: along },
          radius,
        };
      });
    })
    .find((icon) => {
      const box = getIconBox(icon);

      return (
        !blocking.some((obstacle) => isBoxOverlapping(box, obstacle)) &&
        !otherLines.some((line) =>
          buildSegments(line).some(({ from, to }) => isSegmentTouchingBox(from, to, box)),
        )
      );
    });
};

export const getIconBox = (icon: EdgeLabelIcon): ScreenRect => ({
  minX: icon.centre.x - icon.radius,
  maxX: icon.centre.x + icon.radius,
  minY: icon.centre.y - icon.radius,
  maxY: icon.centre.y + icon.radius,
});

/** The edge whose icon the point is on, if any. */
export const findEdgeLabelIconAt = (
  point: Point,
  icons: ReadonlyMap<string, EdgeLabelIconSpot> | undefined,
): string | undefined =>
  [...(icons ?? [])].find(
    ([, { centre, radius }]) => Math.hypot(point.x - centre.x, point.y - centre.y) <= radius,
  )?.[0];

/** The radius of the largest mark disc that sits on the run, or nothing when no mark does. */
const getMarkRadiusOnRun = (run: StraightRun, marks: readonly ScreenRect[]): number => {
  const alongKey = run.axis === "horizontal" ? "x" : "y";
  const start = Math.min(run.from[alongKey], run.to[alongKey]);
  const end = Math.max(run.from[alongKey], run.to[alongKey]);
  const across = run.from[run.axis === "horizontal" ? "y" : "x"];

  return marks.reduce((largest, mark) => {
    const [low, high, crossLow, crossHigh] =
      run.axis === "horizontal"
        ? [mark.minX, mark.maxX, mark.minY, mark.maxY]
        : [mark.minY, mark.maxY, mark.minX, mark.maxX];
    const isOnRun = low < end && high > start && crossLow < across && across < crossHigh;

    return isOnRun ? Math.max(largest, (crossHigh - crossLow) / 2) : largest;
  }, 0);
};

/**
 * A spot beside the line for every label of every edge.
 *
 * The longest straight run first and the next longest after it. On a run, above and then below
 * a horizontal one, right and then left of a vertical one — the plate's near edge a fixed gap
 * from the line, never across it. A label is never wider than its run and the `spillWidth` past each
 * end of it, so it wraps to two lines or the run is not used. A spot is clear when no line, no
 * plate and no mark is under it, nothing covers it, and no card beyond the outer `spillWidth` of its frame. When no spot
 * is clear the label becomes an icon on the line, in the first spot clear of everything. A plate
 * or an icon that is placed joins the boxes for the next edge.
 */
export const buildEdgeLabelPlacements = (
  requests: readonly EdgeLabelRequest[],
  obstacles: EdgeLabelObstacles,
  metrics: EdgeLabelMetrics,
): Map<string, EdgeLabelPlacement> => {
  const placedBoxes: ScreenRect[] = [];
  const placements = new Map<string, EdgeLabelPlacement>();

  requests.forEach(({ edgeId, rows, path, slot }) => {
    const runs = buildStraightRuns(path)
      .map((run) => buildFreePart(run, obstacles.cards))
      .filter((run) => run.length > 0)
      .sort((left, right) => right.length - left.length);
    const widestRun = runs[0];
    if (widestRun === undefined) return;

    const buildRowsBesideRun = (run: StraightRun, maximumTextWidth: number) => {
      const sizes = buildRowSizes(rows, maximumTextWidth, metrics);
      const markRadius = getMarkRadiusOnRun(run, obstacles.boxes);
      // A mark on the run lifts the plate clear of it.
      const rowMetrics =
        markRadius > 0
          ? { ...metrics, gap: Math.max(metrics.gap, markRadius + metrics.markGap) }
          : metrics;
      const sides: LabelPosition[] =
        run.axis === "horizontal" ? ["above", "below"] : ["right", "left"];

      return sizes === undefined
        ? []
        : sides.map((side) => buildRowsBeside(run, side, sizes, rowMetrics));
    };

    const getRoomOnRun = (run: StraightRun) => run.length - metrics.padding.x * 2;
    const getRoomWithSpill = (run: StraightRun) => getRoomOnRun(run) + metrics.spillWidth * 2;
    // Along a horizontal run the text width fits the run. Beside a vertical run the height fits
    // it, and the width is the reveal width, then half of it.
    const getTextWidthLimits = (run: StraightRun): number[] => {
      const widestText = metrics.relaxedWidth - metrics.padding.x * 2;

      return run.axis === "horizontal" ? [getRoomWithSpill(run)] : [widestText, widestText / 2];
    };
    const isFittingRun = (run: StraightRun, candidate: readonly PlacedEdgeLabelRow[]) => {
      if (run.axis === "horizontal") return true;

      const boxes = candidate.map(getRowBox);
      const height =
        Math.max(...boxes.map((box) => box.maxY)) - Math.min(...boxes.map((box) => box.minY));

      return height <= run.length + metrics.spillWidth * 2;
    };
    const crowded = { ...obstacles, boxes: [...obstacles.boxes, ...placedBoxes] };
    const slotRun = slot && runs.find((run) => isOnRun(run, slot.centre));
    const atSlot =
      slot && slotRun
        ? getTextWidthLimits(slotRun).flatMap((limit) => {
            const sizes = buildRowSizes(rows, limit, metrics);
            return sizes ? buildRowsAtSlot(slotRun, slot, sizes, metrics) : [];
          })
        : [];
    const linesOffSlot = slot && [
      ...crowded.lines.filter((line) => line !== path),
      ...buildLinesOffRun(path, slot.centre),
    ];
    const isClearAtSlot = (candidate: SlotCandidate, spillWidth: number) =>
      isClear(
        candidate.rows,
        candidate.isOnRun && linesOffSlot ? { ...crowded, lines: linesOffSlot } : crowded,
        spillWidth,
      );
    // A slot that the panel covers or the screen does not show has no label to move: the label
    // returns when the slot is seen, and does not jump to another run meanwhile.
    const isSlotUnseen =
      slot !== undefined &&
      (obstacles.hidden.some((covered) => isPointInBox(slot.centre, covered)) ||
        (obstacles.viewport !== undefined && !isPointInBox(slot.centre, obstacles.viewport)));
    // At the slot, touching no card, and then spilling onto one.
    const clear = isSlotUnseen
      ? undefined
      : (atSlot.find((candidate) => isClearAtSlot(candidate, 0))?.rows ??
        atSlot.find((candidate) => isClearAtSlot(candidate, metrics.spillWidth))?.rows ??
        runs
          .flatMap((run) =>
            getTextWidthLimits(run)
              .flatMap((limit) => buildRowsBesideRun(run, limit))
              .filter((candidate) => isFittingRun(run, candidate)),
          )
          .find((candidate) => isClear(candidate, crowded, metrics.spillWidth)));
    const icon =
      clear === undefined && !isSlotUnseen
        ? findIconSpot(buildStraightRuns(path), path, obstacles, placedBoxes, metrics.iconRadius)
        : undefined;

    const relaxedWidth = Math.max(getRoomOnRun(widestRun), metrics.relaxedWidth);
    const relaxed =
      buildRowsBesideRun(widestRun, relaxedWidth)[0] ??
      buildRowsBeside(
        widestRun,
        widestRun.axis === "horizontal" ? "above" : "right",
        rows.map(({ key, text }) => ({
          key,
          lines: [text],
          width: metrics.getTextWidth(text) + metrics.padding.x * 2,
          height: metrics.lineHeight + metrics.padding.y * 2,
        })),
        metrics,
      );

    if (clear) placedBoxes.push(...clear.map(getRowBox));
    if (icon) placedBoxes.push(getIconBox(icon));
    placements.set(edgeId, { clear, icon, relaxed });
  });

  return placements;
};
