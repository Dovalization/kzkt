import { buildEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { GRID_ALPHA } from "@/board/grid";
import { getCardBounds } from "@/board/node-geometry";
import { buildProjector } from "@/board/projection";
import { components } from "@/components/canvas/registry";

import type { OpeningGeometry } from "./opening-film";
import type { BoardLight } from "@/board/light";
import type { Camera, Point, ScreenSize, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/** The stops of the page, in order: the hero, the three moments of the board demo, the ending. */
export const STOP = { hero: 0, run: 1, close: 2, fix: 3, end: 4 } as const;
export const DEMO_STOPS = [STOP.run, STOP.close, STOP.fix] as const;

/** The page's grid is the board's, at the board's own alpha, in CSS percent. */
export const GROUND_GRID_PCT = {
  major: Math.round(GRID_ALPHA.major * 100),
  minor: Math.round(GRID_ALPHA.minor * 100),
};

/** Below this width the text sits above the board rather than beside it. */
const NARROW_PX = 760;
/** The header, then the traffic bar under it: the board's frames start below both. */
const HEADER_PX = 56;
const BAR_TOP_PX = HEADER_PX + 16;
const BAR_HEIGHT_PX = 56;
/** Under the hero, the bar stands this far below its text, over the board. */
const HERO_BAR_GAP_PX = 16;
/** On a short screen the hero's board keeps this much room, and runs on below the screen's foot. */
const HERO_LEAST_ROOM_PX = 220;
/** How far the bar moves down from its place at the top to stand under the hero's text. */
export const toHeroBarOffset = (heroBottomPosition: number): number =>
  heroBottomPosition + HERO_BAR_GAP_PX - BAR_TOP_PX;

/** Where the traffic bar sits, as a style: the frames below are measured from it. */
export const BAR_STYLE = { top: BAR_TOP_PX, height: BAR_HEIGHT_PX };
/** The opening starts below the fixed header. */
export const HERO_TOP_STYLE = { paddingTop: HEADER_PX + 96 };
const BOARD_TOP_PX = BAR_TOP_PX + BAR_HEIGHT_PX + 24;
const BOARD_BOTTOM_PX = 36;
/** A stop whose shadow fades the bottom of the screen keeps its cards above that fade. */
const FADED_BOTTOM_PX = 110;
/** On a narrow screen, the share of the height the text takes above the board. */
const NARROW_TEXT_SHARE = 0.42;
/** The fix's text is the tallest on a phone: its board starts lower, clear of the figure. */
const NARROW_FIX_TEXT_SHARE = 0.55;

/** Which side of the board a stop's text sits on. The close view puts it at the right. */
type TextSide = "left" | "right";
export const TEXT_SIDE: Record<number, TextSide> = {
  [STOP.run]: "left",
  [STOP.close]: "right",
  [STOP.fix]: "left",
};

interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The page's column: Tailwind's container, with a text column of its own beside the board. */
interface Column {
  isNarrow: boolean;
  left: number;
  right: number;
  text: number;
  gap: number;
}

const toColumn = (width: number, height: number): Column => {
  const isNarrow = width < NARROW_PX;
  const content = Math.min(1280, width - (isNarrow ? 32 : 96));
  const left = (width - content) / 2;
  const isRoomy = width >= 1500 && height >= 820;
  return {
    isNarrow,
    left,
    right: left + content,
    text: isRoomy ? 404 : Math.min(336, content * 0.28),
    gap: 44,
  };
};

/** Where the board may draw a stop's subject, beside or under its text. */
export const toBoardArea = ({
  stop,
  screen,
  heroBottomPosition,
}: {
  stop: number;
  screen: ScreenSize;
  heroBottomPosition: number;
}): ScreenBox => {
  const { width, height } = screen;
  const column = toColumn(width, height);
  if (stop === STOP.hero) {
    const top = heroBottomPosition + HERO_BAR_GAP_PX + BAR_HEIGHT_PX + 24;
    return {
      left: 24,
      top,
      right: width - 24,
      bottom: Math.max(height - 24, top + HERO_LEAST_ROOM_PX),
    };
  }
  if (stop === STOP.end) return { left: 24, top: 24, right: width - 24, bottom: height - 24 };
  if (column.isNarrow) {
    return {
      left: column.left,
      top: Math.max(
        BOARD_TOP_PX,
        height * (stop === STOP.fix ? NARROW_FIX_TEXT_SHARE : NARROW_TEXT_SHARE),
      ),
      right: column.right,
      bottom: height - 16,
    };
  }
  const isTextLeft = TEXT_SIDE[stop] !== "right";
  return {
    left: isTextLeft ? column.left + column.text + column.gap : column.left,
    top: BOARD_TOP_PX,
    right: isTextLeft ? column.right : column.right - column.text - column.gap,
    bottom: height - (stop === STOP.close ? BOARD_BOTTOM_PX : FADED_BOTTOM_PX),
  };
};

const toBounds = (positions: readonly { x: number; y: number }[]): WorldRect | undefined => {
  const boxes = positions.map(getCardBounds);
  if (boxes.length === 0) return undefined;
  return {
    minX: Math.min(...boxes.map((box) => box.minX)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    minY: Math.min(...boxes.map((box) => box.minY)),
    maxY: Math.max(...boxes.map((box) => box.maxY)),
  };
};

const toPositions = (design: Design, ids: ReadonlySet<string>) =>
  Object.entries(design.layout ?? {})
    .filter(([id]) => ids.has(id))
    .map(([, position]) => position);

/** What each demo stop is about: the cards it lights and frames. */
export interface StopSubjects {
  /** Stop 1: from the node that calls the broken one to the end of the board. */
  run: ReadonlySet<string>;
  /** Stop 2: the broken node alone. */
  close: ReadonlySet<string>;
  /** Stop 3: the fixed node and the node that is next, with what sits between them. */
  fix: ReadonlySet<string>;
}

export const findStopSubjects = (
  design: Design,
  brokenId: string,
  nextId: string | undefined,
): StopSubjects => {
  const layout = design.layout ?? {};
  const broken = layout[brokenId];
  const callers = design.edges
    .filter((edge) => edge.to.nodeId === brokenId)
    .map((edge) => layout[edge.from.nodeId])
    .filter((position) => position !== undefined);
  const fromX = Math.min(broken?.x ?? 0, ...callers.map((position) => position.x));
  const run = new Set(
    Object.entries(layout)
      .filter(([, position]) => position.x >= fromX)
      .map(([id]) => id),
  );
  const next = nextId === undefined ? undefined : layout[nextId];
  const fixBox =
    broken && next
      ? {
          minX: Math.min(broken.x, next.x),
          maxX: Math.max(broken.x, next.x),
          minY: Math.min(broken.y, next.y),
          maxY: Math.max(broken.y, next.y),
        }
      : undefined;
  const fix = new Set(
    fixBox
      ? Object.entries(layout)
          .filter(
            ([, position]) =>
              position.x >= fixBox.minX &&
              position.x <= fixBox.maxX &&
              position.y >= fixBox.minY &&
              position.y <= fixBox.maxY,
          )
          .map(([id]) => id)
      : [brokenId],
  );
  return { run, close: new Set([brokenId]), fix };
};

export const toStopSubject = (
  stop: number,
  subjects: StopSubjects,
): ReadonlySet<string> | undefined =>
  stop === STOP.run
    ? subjects.run
    : stop === STOP.close
      ? subjects.close
      : stop === STOP.fix
        ? subjects.fix
        : undefined;

/** The camera that puts a world box in the middle of a screen box, at a share of the room. */
const fitBox = (box: WorldRect, area: ScreenBox, screen: ScreenSize, share: number): Camera => {
  const zoom =
    Math.min(
      Math.max(1, area.right - area.left) / (box.maxX - box.minX),
      Math.max(1, area.bottom - area.top) / (box.maxY - box.minY),
    ) * share;
  const centreX = (box.minX + box.maxX) / 2;
  const centreY = (box.minY + box.maxY) / 2;
  const screenX = (area.left + area.right) / 2;
  const screenY = (area.top + area.bottom) / 2;
  return {
    focusX: centreX - (screenX - screen.width / 2) / zoom,
    focusY: centreY + (screenY - screen.height / 2) / zoom,
    zoom,
  };
};

export interface FrameInput {
  design: Design;
  /** The world's lowest point that the board draws, below the cards: a loop of an edge. */
  drawnBottomPosition: number;
  subjects: StopSubjects;
  screen: ScreenSize;
  /** The screen y of the opening's last line, which the board stays under at the opening. */
  heroBottomPosition: number;
}

/** Room left round a framed subject, per stop: the close view leaves the most. */
const SHARE: Record<number, number> = {
  [STOP.hero]: 0.92,
  [STOP.run]: 0.96,
  [STOP.close]: 0.6,
  [STOP.fix]: 0.86,
  [STOP.end]: 0.9,
};

export const buildStopCamera = (stop: number, input: FrameInput): Camera => {
  const { design, subjects, screen, heroBottomPosition, drawnBottomPosition } = input;
  const area = toBoardArea({ stop, screen, heroBottomPosition });
  const subject = toStopSubject(stop, subjects);
  const all = toBounds(Object.values(design.layout ?? {}));
  const chosen = subject ? toBounds(toPositions(design, subject)) : all;
  const box = chosen ?? { minX: -100, maxX: 100, minY: -100, maxY: 100 };
  const withLoop =
    subject === undefined || stop === STOP.run
      ? { ...box, minY: Math.min(box.minY, drawnBottomPosition) }
      : box;
  return fitBox(withLoop, area, screen, SHARE[stop] ?? 0.9);
};

/** One step between two cameras: the zoom on a log scale, the focus in a line. */
export const mixCamera = (from: Camera, to: Camera, share: number): Camera => ({
  focusX: from.focusX + (to.focusX - from.focusX) * share,
  focusY: from.focusY + (to.focusY - from.focusY) * share,
  zoom: from.zoom * (to.zoom / from.zoom) ** share,
});

/** An edge between two lit cards is lit, an edge with one lit end is half lit, the rest is dim. */
const HALF_LIT_EDGE = 0.55;

export const buildStopLight = (
  design: Design,
  lit: ReadonlySet<string> | undefined,
): BoardLight => {
  const isLit = (id: string) => (lit ? lit.has(id) : true);
  return {
    nodes: new Map(design.nodes.map((node) => [node.id, isLit(node.id) ? 1 : 0])),
    edges: new Map(
      design.edges.map((edge) => {
        const ends = [edge.from.nodeId, edge.to.nodeId].filter(isLit).length;
        return [edge.id, ends === 2 ? 1 : ends === 1 ? HALF_LIT_EDGE : 0];
      }),
    ),
    lift: new Map(),
  };
};

export const mixLight = (from: BoardLight, to: BoardLight, share: number): BoardLight => {
  const mixMap = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>) =>
    new Map(
      [...b].map(([id, level]) => [id, (a.get(id) ?? 1) + (level - (a.get(id) ?? 1)) * share]),
    );
  return {
    nodes: mixMap(from.nodes, to.nodes),
    edges: mixMap(from.edges, to.edges),
    lift: new Map(),
  };
};

/** The soft oval of shadow round a subject: transparent inside, the ground near the text. */
interface Shade {
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  /** Stops of the falloff: share of the radius in percent, and the ground's opacity in percent. */
  stops: readonly (readonly [number, number])[];
  fadesEdges: boolean;
}

const SOFT_STOPS = [
  [50, 0],
  [62, 8],
  [74, 28],
  [86, 54],
  [98, 76],
  [110, 87],
  [122, 91],
] as const;
/** The close view lets more of the ground through: 78 percent at the edge rather than 90. */
const CLOSE_STOPS = [
  [52, 0],
  [78, 42],
  [100, 78],
] as const;
/** The share of the oval's radius that stays nearly clear: a card inside it keeps its words. */
const CLEAR_SHARE = 0.66;
const SHADE_SHAPE: Record<number, { wide: number; round: number }> = {
  [STOP.run]: { wide: 0.95, round: 1.08 },
  [STOP.close]: { wide: 1.03, round: 1.05 },
  [STOP.fix]: { wide: 1.05, round: 1.04 },
};

export const buildStopShade = (
  stop: number,
  input: FrameInput,
  camera: Camera,
): Shade | undefined => {
  const shape = SHADE_SHAPE[stop];
  const subject = toStopSubject(stop, input.subjects);
  const box = subject && toBounds(toPositions(input.design, subject));
  if (!shape || !box) return undefined;
  const column = toColumn(input.screen.width, input.screen.height);
  const centreX =
    input.screen.width / 2 + ((box.minX + box.maxX) / 2 - camera.focusX) * camera.zoom;
  const centreY =
    input.screen.height / 2 - ((box.minY + box.maxY) / 2 - camera.focusY) * camera.zoom;
  const textEdge =
    TEXT_SIDE[stop] === "right" ? column.right - column.text : column.left + column.text;
  // The clear middle of the oval holds the whole subject, and the oval reaches the text.
  const halfDiagonal = (Math.hypot(box.maxX - box.minX, box.maxY - box.minY) / 2) * camera.zoom;
  const holdsSubject = halfDiagonal / CLEAR_SHARE;
  const reach = column.isNarrow
    ? holdsSubject
    : Math.max(holdsSubject, Math.abs(centreX - textEdge) * shape.wide);
  return {
    x: centreX,
    y: centreY,
    radiusX: reach,
    radiusY: reach * shape.round,
    stops: stop === STOP.close ? CLOSE_STOPS : SOFT_STOPS,
    // On a phone the subject reaches the foot of the screen, where a fade would dim it.
    fadesEdges: stop !== STOP.close && !column.isNarrow,
  };
};

/** The CSS background of a shade, painted in the board's ground. */
export const toShadeBackground = (shade: Shade): string => {
  const toGround = (percent: number) =>
    `color-mix(in srgb, var(--canvas-field) ${percent.toString()}%, transparent)`;
  const oval = `radial-gradient(ellipse ${shade.radiusX.toFixed(0)}px ${shade.radiusY.toFixed(0)}px at ${shade.x.toFixed(0)}px ${shade.y.toFixed(0)}px, ${shade.stops
    .map(([at, alpha]) => `${toGround(alpha)} ${at.toString()}%`)
    .join(", ")})`;
  if (!shade.fadesEdges) return oval;
  const top = `linear-gradient(${toGround(82)} 0, ${toGround(62)} 70px, ${toGround(20)} 140px, transparent 200px)`;
  const bottom = `linear-gradient(0deg, ${toGround(82)} 0, ${toGround(62)} 66px, ${toGround(20)} 133px, transparent 190px)`;
  return `${top}, ${bottom}, ${oval}`;
};

/**
 * Where the board draws each card and edge with this camera, in viewport pixels, for a board whose
 * top left corner is at `origin` on the page.
 */
export const getDrawnPlaces = (
  design: Design,
  entryNodeId: string,
  camera: Camera,
  { origin, screen }: { origin: Point; screen: ScreenSize },
): OpeningGeometry => {
  const projector = buildProjector(camera, screen);
  const toPage = (point: Point) => {
    const projected = projector.project(point);
    return { x: origin.x + projected.x, y: origin.y + projected.y };
  };
  const cards = Object.fromEntries(
    Object.entries(design.layout ?? {}).map(([id, position]) => {
      const bounds = getCardBounds(position);
      const topLeft = toPage({ x: bounds.minX, y: bounds.maxY });
      const bottomRight = toPage({ x: bounds.maxX, y: bounds.minY });
      return [id, { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y }];
    }),
  );
  const attachments = buildEdgeAttachments(design, components);
  const edges = design.edges.flatMap((edge) => {
    const attachment = attachments.get(edge.id);
    if (!attachment) return [];
    const points = buildEdgePath(attachment.from, attachment.to, attachment).map(toPage);
    return [{ id: edge.id, from: edge.from.nodeId, to: edge.to.nodeId, points }];
  });
  return { entryNodeId, cards, edges };
};
