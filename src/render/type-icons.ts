import {
  Activity,
  ArrowBigDownDash,
  ArrowUpToLine,
  Ban,
  Braces,
  BuildingComplex,
  ChartScatter,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  CircleSlash,
  Clock,
  Cloud,
  Copy,
  Database,
  DatabaseZap,
  DoorOpen,
  Earth,
  FlagTriangleRight,
  Funnel,
  Gauge,
  Globe,
  GraphHub,
  GraphRing,
  HardHat,
  Hourglass,
  KeyRound,
  Layers,
  Logs,
  Megaphone,
  MessagesSquare,
  MonitorSmartphone,
  Plug2,
  PowerOff,
  Quote,
  Radio,
  RefreshCcw,
  RotateCwFadingClock,
  Scale,
  Server,
  Shapes,
  Shield,
  Snowflake,
  Target,
  TextSearch,
  Users,
  X,
} from "lucide";
import { type Container, Graphics } from "pixi.js";

import { type TypeIconName, typeIconName } from "@/shared/lib/component-icons";

import { getThemeColour } from "./theme";

import type { GroupGlyph } from "@/board/group-kinds";
import type { Point } from "@/board/projection";
import type { EdgeSide } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";
import type { NodeState } from "kzkt/simulation/output";

/**
 * `lucide` rather than `lucide-react`: a Pixi canvas cannot draw a React component, and the vanilla
 * package exports the geometry as a documented API. `lucide-react` has it as `__iconNode` inside
 * `dist/esm/icons/*.mjs`, a deep import into a build directory with no exports map.
 */

/** Lucide draws on a 24×24 grid, centred on (12, 12). */
const LUCIDE_VIEWBOX = 24;

/** Lucide's own stroke weight. Card-face icons use this; badge icons do not — see below. */
const DEFAULT_STROKE_WIDTH = 2;

// A disc leaves far less room than a card face, and a single-weight stroke there read as
// faint rather than as a shape — measured on `saturated`'s own triangle before it was
// replaced, the real reason that kept happening. Badge resolvers (`getStatusBadgeIcon`,
// `getIssueIcon`, `buildAsyncIcon`) set this; card-face ones leave it at the default.
const BADGE_STROKE_WIDTH = 2.5;

/** A badge's glyph is drawn at this share of its disc. */
export const BADGE_ICON_SHARE = 0.6;

/**
 * A warning's disc carries the "!" alone: a triangle round it loses its shape at the size of a
 * disc. It is drawn on the whole disc and not at `BADGE_ICON_SHARE`, so it is as tall as the disc
 * allows. The dot is a ring too small for its stroke to leave a hole, because a glyph here is
 * stroked and never filled.
 */
const WARNING_MARK: IconNode = [
  ["path", { d: "M12 5.6v7.6" }],
  ["circle", { cx: 12, cy: 18, r: 0.3 }],
];
const WARNING_STROKE_WIDTH = 2.9;

/** The plus in a grown port dot — see `buildGrowIcon` for why it is not a hairline. */
const GROW_STROKE_WIDTH = 2.75;

export type IconNode = readonly (readonly [string, Record<string, string | number>])[];

/**
 * Two things lucide leaves to its `<svg>` root and Pixi will not infer.
 *
 * A lucide icon node carries geometry and nothing else — the family sets
 * `fill="none" stroke="currentColor" stroke-width="2"` once, on the root, and
 * every element inherits it. Pixi's parser resolves paint per element and
 * SVG's default fill is BLACK, so handed the geometry alone it drew each icon
 * as a black silhouette, which on a dark node face is an invisible icon that
 * still costs a draw call. Found by looking: the badges were there and unlit.
 *
 * `currentColor` means nothing outside a document either, so the colour is baked in —
 * which is why the cache is keyed on it, and now on stroke width too, as well as the name.
 *
 * An element's own paint wins over these, and its `currentColor` becomes the colour too. A
 * dot that lucide fills, as in `key-round` and `chart-scatter`, otherwise got a second `fill`
 * attribute, and the parser refused the whole icon.
 */
const buildPaintAttributes = (colour: number, strokeWidth: number): Record<string, string> => ({
  fill: "none",
  stroke: `#${colour.toString(16).padStart(6, "0")}`,
  "stroke-width": strokeWidth.toString(),
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
});

const toSvg = (node: IconNode, colour: number, strokeWidth: number): string => {
  const paint = buildPaintAttributes(colour, strokeWidth);
  const elements = node
    .map(([tag, attrs]) => {
      const own = Object.fromEntries(
        Object.entries(attrs)
          // `key` is React's, not SVG's, and Pixi's parser has no use for it.
          .filter(([name]) => name !== "key")
          .map(([name, value]) => [name, value === "currentColor" ? paint.stroke : String(value)]),
      );
      const written = Object.entries({ ...paint, ...own })
        .map(([name, value]) => `${name}="${value}"`)
        .join(" ");
      return `<${tag} ${written} />`;
    })
    .join("");

  // Wrapped in a root element rather than handed over bare. Pixi's own doc
  // example passes a fragment, and its parser then calls `querySelectorAll` for
  // `<defs>` on a document that has no root and throws on null — so the example
  // is wrong and this is what actually parses.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LUCIDE_VIEWBOX.toString()} ${LUCIDE_VIEWBOX.toString()}">${elements}</svg>`;
};

/** Cached so a node that leaves and returns does not reparse its markup. */
const svgCache = new Map<string, string>();

export const buildSvg = (
  name: string,
  node: IconNode,
  colour: number,
  strokeWidth: number,
): string => {
  const key = `${name}:${colour.toString(16)}:${strokeWidth.toString()}`;
  const cached = svgCache.get(key);
  if (cached !== undefined) return cached;

  const svg = toSvg(node, colour, strokeWidth);
  svgCache.set(key, svg);
  return svg;
};

/**
 * The seven archetypes, and what each one is.
 *
 * `datastore` is a cylinder because that is the one shape nobody has to be taught, and
 * `cache` is the same cylinder with a bolt — right rather than a near-miss: a cache IS a
 * store, just a faster one in front of another. The obvious bolt alone is unavailable:
 * lucide's `zap` compresses its arc flags — `a1.5 1.5 0 00-2.474` packs two single-digit
 * flags as `00` — and Pixi's path parser calls that malformed.
 *
 * `queue` and `stream` are deliberately different: one holds things until
 * somebody takes them, the other hands the same thing to everyone.
 */
export const TYPE_ICON_GEOMETRY: Record<TypeIconName, IconNode> = {
  users: Users as IconNode,
  cloud: Cloud as IconNode,
  server: Server as IconNode,
  database: Database as IconNode,
  "database-zap": DatabaseZap as IconNode,
  layers: Layers as IconNode,
  radio: Radio as IconNode,
  "monitor-smartphone": MonitorSmartphone as IconNode,
  "building-complex": BuildingComplex as IconNode,
  "door-open": DoorOpen as IconNode,
  earth: Earth as IconNode,
  "graph-hub": GraphHub as IconNode,
  "graph-ring": GraphRing as IconNode,
  "messages-square": MessagesSquare as IconNode,
  "hard-hat": HardHat as IconNode,
  snowflake: Snowflake as IconNode,
  "key-round": KeyRound as IconNode,
  braces: Braces as IconNode,
  shapes: Shapes as IconNode,
  "text-search": TextSearch as IconNode,
  "chart-scatter": ChartScatter as IconNode,
  logs: Logs as IconNode,
  megaphone: Megaphone as IconNode,
};

/**
 * Icons as pooled display objects, not shapes in the shared context.
 *
 * The obvious version — transform the shared `Graphics` and call `.svg()` — does not work,
 * worth writing down because nothing else says so. Pixi's SVG parser handles `path`,
 * `circle`, `rect`, `line`, `ellipse`, `polyline` and `polygon`, treats `<g>` as a
 * pass-through, and has **no transform support anywhere**: not the `transform` attribute,
 * and not the context's own `translateTransform`/`scaleTransform`, which it ignores.
 * Geometry lands in the icon's own 24-unit space at the canvas origin.
 *
 * Transforming the geometry by hand is not an option either — lucide leans on `path`, and
 * moving path data means parsing and rewriting `d`.
 *
 * A display object has a transform the renderer applies after the fact, which is a
 * different mechanism and does work. So each node owns a `Graphics` built once from its
 * markup and repositioned per frame — the same pooling `renderLabels` uses for `Text`, for
 * the same reason: rebuilding it per frame would reparse the SVG sixty times a second.
 */

/** Keyed by node id, and by icon so a component swap rebuilds rather than lies. */
export interface PooledIcon {
  graphics: Graphics;
  key: string;
}

/**
 * Markup Pixi refused, so it is attempted once rather than every frame.
 *
 * Not defensive padding — it is the difference between a bad icon being a
 * missing icon and being sixty exceptions a second. `Graphics.svg()` throws on
 * a path it cannot read, which left the node out of the pool, which made the
 * next frame try again. Found by adding a cache node and watching the console
 * fill up.
 */
const unparseable = new Set<string>();

const buildIcon = (key: string, markup: string): Graphics | undefined => {
  if (unparseable.has(key)) return undefined;

  try {
    return new Graphics().svg(markup);
  } catch {
    unparseable.add(key);
    console.warn(`[board] icon \`${key}\` is not parseable by Pixi; drawing none`);
    return undefined;
  }
};

/**
 * What to draw for a node, or nothing. Per renderable, and carrying its own
 * colour — a status icon is tinted by the status it reports, where the type
 * icon is one colour for the whole board.
 */
export interface ResolvedIcon {
  name: string;
  node: IconNode;
  /**
   * A theme token, not a resolved colour. `getRowIcon` answers a question about
   * a figure -- which glyph, how big -- and that answer is the same with or
   * without a document; resolving here would make it need one, and a card's
   * figure list is decided in `board/`, tested headlessly, long before a
   * renderer exists.
   */
  colour: string;
  /** `DEFAULT_STROKE_WIDTH` unless a badge resolver set `BADGE_STROKE_WIDTH`. */
  strokeWidth?: number;
  /**
   * A multiplier on the shared size, for a glyph whose own geometry does not
   * fill the 24-unit grid the way its neighbours do. Absent means 1.
   */
  sizeRatio?: number;
}

/** One icon to draw: what it is, where, and how big. */
export interface IconPlacement {
  slot: string;
  icon: ResolvedIcon;
  centre: Point;
  radiusPx: number;
  /** How visible the icon is, 0 to 1; absent is fully. */
  opacityShare?: number;
}

/**
 * Draw a set of icons per subject, pooled across frames.
 */
export const renderIcons = <TSubject extends { id: string }>(
  containerFor: (subjectId: string) => Container | undefined,
  pool: Map<string, PooledIcon>,
  renderables: readonly TSubject[],
  placementsFor: (renderable: TSubject) => readonly IconPlacement[],
): void => {
  const wanted = new Map<string, { subjectId: string; placement: IconPlacement }>();
  renderables.forEach((renderable) => {
    placementsFor(renderable).forEach((placement) => {
      wanted.set(`${renderable.id}\u0000${placement.slot}`, {
        subjectId: renderable.id,
        placement,
      });
    });
  });

  // An icon that resolves to nothing has to be EVICTED, not merely skipped: a node
  // recovering from `saturated` to `healthy` keeps its id, and a pooled `Graphics`
  // left in the container would go on drawing the icon for a status it no longer has.
  // Same for a row whose figure has gone quiet.
  //
  // `destroy` detaches from the parent itself, which is what lets this evict an
  // icon whose node has already taken its own container down.
  [...pool.entries()].forEach(([id, entry]) => {
    if (wanted.has(id)) return;
    entry.graphics.destroy();
    pool.delete(id);
  });

  [...wanted.entries()].forEach(([id, { subjectId, placement }]) => {
    const { icon, centre, radiusPx } = placement;
    const container = containerFor(subjectId);
    if (!container) return;

    const strokeWidth = icon.strokeWidth ?? DEFAULT_STROKE_WIDTH;
    const key = `${icon.name}:${icon.colour}:${strokeWidth.toString()}`;
    const existing = pool.get(id);

    if (existing && existing.key !== key) {
      existing.graphics.destroy();
      pool.delete(id);
    }

    const built =
      pool.get(id)?.graphics ??
      buildIcon(key, buildSvg(icon.name, icon.node, getThemeColour(icon.colour), strokeWidth));
    if (!built) return;

    const entry = pool.get(id) ?? { key, graphics: built };

    if (!pool.has(id)) {
      entry.graphics.pivot.set(LUCIDE_VIEWBOX / 2, LUCIDE_VIEWBOX / 2);
      container.addChild(entry.graphics);
      pool.set(id, entry);
    }

    entry.graphics.position.set(centre.x, centre.y);
    entry.graphics.scale.set(getIconScale(radiusPx, icon));
    entry.graphics.alpha = placement.opacityShare ?? 1;
  });
};

/** What `renderTypeIcons` needs of a node, which is less than a `RenderableNode`. */
export interface RenderableLike {
  id: string;
  position: Point;
  component: ComponentDefinition | undefined;
  state: NodeState | undefined;
}

/**
 * The icon for each status that has one.
 *
 * `healthy` deliberately has none: an icon on every node in a working design marks none of
 * them, and `buildStatusBadges` does not emit a status badge for a healthy node at all.
 */
export const BY_STATUS: Partial<Record<NodeStatus, { name: string; node: IconNode }>> = {
  idle: { name: "circle-dashed", node: CircleDashed as IconNode },
  // The same stack `TYPE_ICON_GEOMETRY.layers` draws and `backlog` wears below — see
  // `FIGURE_ICON` — so a node piling up work reads as the same shape a queue IS.
  queueing: { name: "layers", node: Layers as IconNode },
  // A prohibited sign rather than a trend line: shedding is a CHOICE to refuse the
  // overflow, not a passive decline.
  shedding: { name: "ban", node: Ban as IconNode },
  // A funnel: a limit lets a set rate through and turns the rest away at the door.
  limited: { name: "funnel", node: Funnel as IconNode },
  // Not `triangle-alert`: a thin outline is mostly empty space, faint at badge size
  // rather than a shape. `Flame` was tried and dropped too: its one curved path
  // draws as a thin stroked outline rather than a filled silhouette, and reads as
  // a smudge at badge size.
  saturated: { name: "arrow-big-down-dash", node: ArrowBigDownDash as IconNode },
  down: { name: "power-off", node: PowerOff as IconNode },
  "retry-storm": { name: "refresh-ccw", node: RefreshCcw as IconNode },
};

/**
 * The type icon for a node, as a resolver.
 */
export const buildTypeIconResolver =
  (colour: string) =>
  (renderable: RenderableLike): ResolvedIcon | undefined => {
    const { component } = renderable;
    if (!component) return undefined;

    const name = typeIconName(component);
    return { name, node: TYPE_ICON_GEOMETRY[name], colour };
  };

export const FIGURE_ICON: Record<string, IconNode> = {
  // `Copy`, which is two offset rectangles — the same idea the replica stack behind the
  // card draws, so the icon and the stack say "there are several of these" the same way.
  replicas: Copy as IconNode,
  // A pulse line: usage is a live reading, moving with load, the same way `Activity`
  // already reads as "how much is happening" on the traffic bar. Not `Zap` — its raw
  // path compresses an arc flag Pixi's parser calls malformed; see `TYPE_ICON_GEOMETRY`.
  utilisation: Activity as IconNode,
  p99: Gauge as IconNode,
  // The row `p99` gives way to, and a shape that says why: a plug is a
  // connection you make and leave in, which is the whole difference between
  // holding and waiting that the figure exists to draw. `Gauge` would have read
  // as another rate.
  "in flight": Plug2 as IconNode,
  "call wait": Clock as IconNode,
  // The row that takes `call wait`'s place on a full pool, so it keeps the same mark.
  "waits on": Clock as IconNode,
  "hit rate": Target as IconNode,
  "skew penalty": Scale as IconNode,
  errors: X as IconNode,
  backlog: Layers as IconNode,
  // A ceiling, and the refusals above it, which a 429 is.
  limit: ArrowUpToLine as IconNode,
  refused: CircleSlash as IconNode,
};

/**
 * Size corrections, per figure.
 *
 * Every icon is drawn to one radius, which assumes each fills its 24-unit grid
 * about equally. `Plug2` does not: its body is narrow and its prongs sit well
 * inside the box, so at the shared size it reads a step smaller than the
 * `Activity` and `Clock` either side of it in the same column.
 *
 * A nudge rather than a mechanism. A glyph needing much more than this is the
 * wrong glyph, and the table is here so the next one is a line rather than a
 * special case in the draw loop.
 */
const FIGURE_ICON_SIZE_RATIO: Record<string, number> = { "in flight": 1.15 };

/**
 * A placement's radius turned into a Pixi scale, times whatever correction the
 * glyph itself needs.
 */
export const getIconScale = (radius: number, icon: ResolvedIcon): number =>
  ((radius * 2) / LUCIDE_VIEWBOX) * (icon.sizeRatio ?? 1);

/**
 * The mark beside one body row.
 *
 * A row the STATUS has taken resolves through `BY_STATUS` rather than `FIGURE_ICON`,
 * because its label is a state rather than a figure's name — `saturated`, not `utilisation`.
 * That is also what keeps the row and the badge under the same card showing one shape
 * for one state: both read this map.
 */
export const getRowIcon = (row: {
  label: string;
  status?: NodeStatus;
  isFailing?: boolean;
}): ResolvedIcon | undefined => {
  if (row.isFailing) return { name: "x", node: X as IconNode, colour: "canvas-label-dim" };
  const taken = row.status === undefined ? undefined : BY_STATUS[row.status];
  if (taken) return { name: taken.name, node: taken.node, colour: "canvas-label-dim" };

  const node = FIGURE_ICON[row.label];
  if (!node) return undefined;

  const sizeRatio = FIGURE_ICON_SIZE_RATIO[row.label];
  return {
    name: row.label,
    node,
    colour: "canvas-label-dim",
    ...(sizeRatio === undefined ? {} : { sizeRatio }),
  };
};

// Every badge-context icon shares this colour and weight — the disc carries the
// severity, the icon carries the kind, bolder because a disc needs it to stay legible.
const buildBadgeIcon = (name: string, node: IconNode): ResolvedIcon => ({
  name,
  node,
  colour: "destructive-foreground",
  strokeWidth: BADGE_STROKE_WIDTH,
});

/**
 * The icon for one entry in the status badge row.
 *
 * A status badge takes the same shape `BY_STATUS` gives the card's status row, so the
 * row and the badge cannot show different icons for one state. A fault takes its `FIGURE_ICON`.
 */
export const getStatusBadgeIcon = (badge: {
  label: string;
  status?: NodeStatus;
  isFailing?: boolean;
  severity?: Severity;
}): ResolvedIcon | undefined => {
  // The SAME icon an edge's issue disc wears for this severity — see `getIssueIcon`.
  if (badge.severity) return getIssueIcon(badge.severity);

  if (badge.status) {
    const notable = BY_STATUS[badge.status];
    if (notable) return buildBadgeIcon(notable.name, notable.node);

    // The same icon `getIssueIcon` draws for `"error"`: not a rule's graded claim, but still
    // "something is flagged, no more specific shape for it" — see `getIssueIcon`.
    return badge.isFailing ? buildBadgeIcon("x", X as IconNode) : undefined;
  }

  const node = FIGURE_ICON[badge.label];
  return node ? buildBadgeIcon(badge.label, node) : undefined;
};

/**
 * The icon for an issue sitting on an edge, one per severity.
 */
export const getIssueIcon = (severity: Severity): ResolvedIcon => {
  if (severity === "info")
    return buildBadgeIcon("flag-triangle-right", FlagTriangleRight as IconNode);
  if (severity === "warn")
    return {
      ...buildBadgeIcon("warning-mark", WARNING_MARK),
      strokeWidth: WARNING_STROKE_WIDTH,
      sizeRatio: 1 / BADGE_ICON_SHARE,
    };
  return buildBadgeIcon("x", X as IconNode);
};

/**
 * The icon for an edge's MODE, which is drawn only when the mode is `async`.
 *
 * Sync gets nothing. It is the schema's default and the ordinary case, and an
 * icon on every edge of a design marks none of them — the same argument
 * `buildStatusBadges` makes for drawing no badge on a healthy node. Absence means
 * synchronous, which is one thing to learn instead of two.
 */
export const buildAsyncIcon = (): ResolvedIcon =>
  buildBadgeIcon("rotate-cw-fading-clock", RotateCwFadingClock as IconNode);

/**
 * An async edge the caller WAITS on, which is a different fact from async.
 */
export const buildAwaitedIcon = (): ResolvedIcon =>
  buildBadgeIcon("hourglass", Hourglass as IconNode);

const GROUP_GLYPH_GEOMETRY: Record<GroupGlyph, IconNode> = {
  shield: Shield as IconNode,
  globe: Globe as IconNode,
  server: Server as IconNode,
};

/** The glyph before a group's name for one of the glyphs its kinds ask for. */
export const getGroupGlyphIcon = (glyph: GroupGlyph): ResolvedIcon => ({
  name: glyph,
  node: GROUP_GLYPH_GEOMETRY[glyph],
  colour: "canvas-label-dim",
});

/**
 * The mark for a label that does not fit beside its line, and says its words on hover.
 */
export const buildLabelIcon = (): ResolvedIcon => buildBadgeIcon("quote", Quote as IconNode);

/** Which way each dot's chevron points: away from the card, at what it makes. */
const GROW_CHEVRON: Record<EdgeSide, Pick<ResolvedIcon, "name" | "node">> = {
  // World +y is UP, so the side called "top" points up the screen.
  top: { name: "chevron-up", node: ChevronUp as IconNode },
  bottom: { name: "chevron-down", node: ChevronDown as IconNode },
  left: { name: "chevron-left", node: ChevronLeft as IconNode },
  right: { name: "chevron-right", node: ChevronRight as IconNode },
};

/**
 * The chevron inside the port dot under the pointer.
 *
 * **A chevron, not an arrow, and the difference is the shaft.** The board
 * already draws arrowheads to mean which way traffic runs, so a full arrow
 * beside a card gets read as an edge before it gets read as a control. A
 * chevron has no shaft and no tail: it says "further this way" about the place
 * it sits rather than tracing a path into it, which is what keeps the two
 * apart. A plus stood here first and said "add one" with no direction at all —
 * true, and it left the dot's own side doing all the work of saying where.
 *
 * **Darker than the dot, and that is a measurement rather than a preference.**
 * The dot is `canvas-port-out` — `#7dd3fc`, a light sky blue — so the board's own
 * foreground on it is 1.30:1, which is not a glyph so much as a suggestion of
 * one. A light chevron was tried twice and came back out both times.
 *
 * Two ways round it were measured and both cost more than they bought.
 * Darkening the DOT drops it from 9.77:1 to 1.72:1 against the card it sits on,
 * so it all but vanishes into the card — and a dot that cannot be seen is the
 * whole affordance gone. Filling it dark with a bright RING keeps both numbers,
 * and was built and rejected on the look: it turns a dot into a button, which is
 * a heavier thing than this mark wants to be.
 *
 * So the dot stays bright and the glyph goes dark. `canvas-grid-minor` is the
 * LIGHTEST that still clears AA on it, at 5.68:1 — deliberately not the darkest
 * available (`background` is 11.52:1), because a near-black chevron reads as a
 * hole punched in the dot rather than a mark on it.
 */
export const buildGrowIcon = (side: EdgeSide): ResolvedIcon => ({
  ...GROW_CHEVRON[side],
  colour: "canvas-grid-minor",
  // A shade heavier than a badge's, because this one is knocked OUT of its disc
  // rather than drawn on it — a hairline reads as a scratch on the fill.
  strokeWidth: GROW_STROKE_WIDTH,
});
