import {
  Activity,
  ArrowBigDownDash,
  ArrowUpToLine,
  Ban,
  Boxes,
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
  FlagTriangleRight,
  Funnel,
  Gauge,
  Hourglass,
  Layers,
  MessageSquareText,
  Plug,
  Plug2,
  PowerOff,
  Radio,
  RotateCwFadingClock,
  Scale,
  Server,
  Target,
  Users,
  X,
} from "lucide";
import { type Container, Graphics } from "pixi.js";

import { type TypeIconName, typeIconName } from "@/shared/lib/component-icons";

import { getThemeColour } from "./theme";

import type { Point } from "@/board/projection";
import type { EdgeSide } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";
import type { NodeState } from "kzkt/simulation/output";

/**
 * What a node IS, as an icon rather than a word.
 *
 * `ComponentDefinition.icon` has been set on every component in the registry since
 * Phase 0 — `server`, `cache`, `client`, `database` — and rendered nowhere. The
 * board named a component only in its caption, so a glance told you how loaded
 * something was and not what it was.
 *
 * ── Why `lucide` and not `lucide-react` ──────────────────────
 *
 * Same icons, same project, same family as the chrome — the whole point of not picking a
 * second set. The board is a Pixi canvas, so a React component cannot be drawn into it;
 * what is needed is the geometry, and the vanilla package exports exactly that as a
 * documented API. `lucide-react` has it too, as `__iconNode` inside `dist/esm/icons/*.mjs`,
 * but that is a deep import into a build directory with no exports map to promise it stays.
 *
 * Tree-shaken to the icons named above rather than the 2,006 available.
 *
 * ── Why the SVG round trip ───────────────────────────────────
 *
 * `Graphics.svg()` parses an SVG fragment, and an `IconNode` is already `[tag, attrs]`
 * pairs — serialising one back to markup is a dozen lines against writing an interpreter
 * for `rect`, `line`, `circle`, `polyline`, `ellipse` and `path` by hand. Pixi does that
 * work already.
 *
 * ── Why this can be screen space now ─────────────────────────
 *
 * Icons draw axis-aligned at a uniform scale, which is what the square-on camera bought.
 * Under the pitched camera each one would have had to be a textured quad leaning with the
 * face, or it would have read as a sticker floating above the board.
 */

/** Lucide draws on a 24×24 grid, centred on (12, 12). */
const LUCIDE_VIEWBOX = 24;

/** Lucide's own stroke weight. Card-face icons use this; badge icons do not — see below. */
const DEFAULT_STROKE_WIDTH = 2;

// A disc leaves far less room than a card face, and a single-weight stroke there read as
// faint rather than as a shape — measured on `saturated`'s own triangle before it was
// replaced, the real reason that kept happening. Badge resolvers (`getStatusBadgeIcon`,
// `getFindingIcon`, `buildAsyncIcon`) set this; card-face ones leave it at the default.
const BADGE_STROKE_WIDTH = 2.5;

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
 */
const buildStrokeAttributes = (colour: number, strokeWidth: number): string =>
  `fill="none" stroke="#${colour.toString(16).padStart(6, "0")}" stroke-width="${strokeWidth.toString()}" stroke-linecap="round" stroke-linejoin="round"`;

const toSvg = (node: IconNode, colour: number, strokeWidth: number): string => {
  const elements = node
    .map(([tag, attrs]) => {
      const written = Object.entries(attrs)
        // `key` is React's, not SVG's, and Pixi's parser has no use for it.
        .filter(([name]) => name !== "key")
        .map(([name, value]) => `${name}="${String(value)}"`)
        .join(" ");
      return `<${tag} ${written} ${buildStrokeAttributes(colour, strokeWidth)} />`;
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

const buildSvg = (name: string, node: IconNode, colour: number, strokeWidth: number): string => {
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
 *
 * Shape count is a real constraint at eighteen pixels. `memory-stick` was the
 * first replacement for `zap` and draws eleven, which at this size is a smudge.
 *
 * WHICH mark each type wears is not decided here — `shared/lib/component-icons.ts` holds
 * that, because the frame has to draw the same marks and cannot mount a `Graphics`. This is
 * the board's half of the binding: a name to the geometry Pixi can parse.
 *
 * Exported, with `BY_STATUS`, for the `src/stories/` icon gallery — pulling from this map
 * rather than a hand-copied list is what keeps it from drifting out of step with the board.
 */
export const TYPE_ICON_GEOMETRY: Record<TypeIconName, IconNode> = {
  users: Users as IconNode,
  cloud: Cloud as IconNode,
  server: Server as IconNode,
  database: Database as IconNode,
  "database-zap": DatabaseZap as IconNode,
  layers: Layers as IconNode,
  radio: Radio as IconNode,
  boxes: Boxes as IconNode,
  plug: Plug as IconNode,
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
  /**
   * Which icon on the node this is. Anything stable per node — a fixed name for the
   * type icon, the row index for a body figure.
   *
   * Part of the pool key, so a card carrying five icons keeps five `Graphics` and
   * does not rebuild them when one row's figure changes.
   */
  slot: string;
  icon: ResolvedIcon;
  centre: Point;
  radiusPx: number;
}

/**
 * Draw a set of icons per subject, pooled across frames.
 *
 * Takes placements rather than one icon per subject, because a card's body is a column
 * of figures each with its own icon — five on a busy node. The single-icon callers
 * pass a one-element array, which is why there is one implementation of the eviction
 * and rebuild logic rather than two that drift.
 *
 * Generic over the subject, and `{ id: string }` is honestly all it ever needed — the id
 * is half the pool key and everything else goes straight to `placementsFor` untouched.
 * Widened when EDGES grew an icon: an edge is not a `RenderableLike` and never will be, and
 * the alternative was a second copy of the eviction pass for the one caller that is not a node.
 *
 * `containerFor` takes the SUBJECT's id rather than the pool key, because where an
 * icon belongs is a fact about the thing it marks: a node's icons go into that
 * node's own container, so they cannot land on the card in front of it, while
 * every edge's badge goes into one shared layer beside the discs the edge layer
 * drew under them. `NodeStage` has the reasoning.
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
    // Resolved before anything is built, so an icon with nowhere to go costs no
    // parsed SVG. It cannot happen — `renderNodes` runs first and stages every
    // renderable — which is exactly why it is cheap to honour.
    const container = containerFor(subjectId);
    if (!container) return;

    const strokeWidth = icon.strokeWidth ?? DEFAULT_STROKE_WIDTH;
    const key = `${icon.name}:${icon.colour}:${strokeWidth.toString()}`;
    const existing = pool.get(id);

    // A slot whose icon changed keeps its key and needs new geometry.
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
      // Lucide centres on (12, 12) of its 24-unit grid; the pivot is what lets
      // `position` mean the middle of the icon rather than its top-left.
      entry.graphics.pivot.set(LUCIDE_VIEWBOX / 2, LUCIDE_VIEWBOX / 2);
      container.addChild(entry.graphics);
      pool.set(id, entry);
    }

    entry.graphics.position.set(centre.x, centre.y);
    entry.graphics.scale.set(getIconScale(radiusPx, icon));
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
 *
 * This used to feed a single corner badge through `badgeIconFor`/`badgeColourFor`, which
 * chose ONE icon for a node by priority — a notable status outranking a bare failure rate.
 * The band is a row now, so nothing has to be chosen: every badge is drawn, and
 * `getStatusBadgeIcon` resolves one at a time. The priority those two encoded survives as
 * the ORDER `buildStatusBadges` returns, status first because it says why. Exported, see
 * `TYPE_ICON_GEOMETRY`.
 */
export const BY_STATUS: Partial<Record<NodeStatus, { name: string; node: IconNode }>> = {
  // `idle` had no entry, so a node with no traffic drew a disc with nothing knocked out of
  // it — a blank chip that read as a rendering fault rather than as a state. Dashed,
  // because the shape is present and the thing it outlines is not.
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
};

/**
 * The type icon for a node, as a resolver.
 *
 * `colour` is closed over rather than taken per renderable: what a node IS does
 * not change with how it is doing, so the whole board draws these in one tint.
 */
export const buildTypeIconResolver =
  (colour: string) =>
  (renderable: RenderableLike): ResolvedIcon | undefined => {
    const { component } = renderable;
    if (!component) return undefined;

    const name = typeIconName(component);
    return { name, node: TYPE_ICON_GEOMETRY[name], colour };
  };

/**
 * The icon beside each figure in a card's body.
 *
 * Chosen so a card is scannable WITHOUT reading it — the shape of the column tells you
 * what kind of node this is and whether anything is wrong, before any word resolves.
 * The words stay, because an icon on this canvas has nothing to ask: the board is Pixi
 * and the HTML overlay that could have carried a tooltip was removed.
 *
 * Reusing icons the board already draws where the meaning is the same: `ArrowBigDownDash`
 * and `Ban` are the status icons for saturation and shedding, so a fault row carries the
 * same shape the badge below the card would.
 */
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
 * The icon for one body row, or nothing if the label has none.
 *
 * Figures only. It used to resolve a status too, for the status ROW — and that row left for
 * the badge row under the card, so the branch was resolving something no caller could pass.
 * `getStatusBadgeIcon` is where a status becomes a shape now.
 */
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
 *
 * Pulled out of the draw loop because it is the only arithmetic in there, and
 * the loop needs a live Pixi context to run at all — so inline it was the one
 * step of this that no test could reach.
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
 * row and the badge cannot show different icons for one state. A fault takes its
 * `FIGURE_ICON`, which is the same shape the figure had while it was still a body row —
 * so moving the faults out here changed where they are drawn and not what they look like.
 */
export const getStatusBadgeIcon = (badge: {
  label: string;
  status?: NodeStatus;
  isFailing?: boolean;
  severity?: Severity;
}): ResolvedIcon | undefined => {
  // The SAME icon an edge's finding disc wears for this severity — see `getFindingIcon`.
  if (badge.severity) return getFindingIcon(badge.severity);

  if (badge.status) {
    const notable = BY_STATUS[badge.status];
    if (notable) return buildBadgeIcon(notable.name, notable.node);

    // The same icon `getFindingIcon` draws for `"warn"`: not a rule's graded claim, but still
    // "something is flagged, no more specific shape for it" — see `getFindingIcon`.
    return badge.isFailing ? buildBadgeIcon("x", X as IconNode) : undefined;
  }

  const node = FIGURE_ICON[badge.label];
  return node ? buildBadgeIcon(badge.label, node) : undefined;
};

/**
 * The icon for a finding sitting on an edge, one per severity.
 *
 * `error` and `warn` share `X`: a rule firing at either is still a rule firing, and
 * `SEVERITY_COLOUR`'s red-to-amber ramp already says how bad — a shape per tier was
 * tried several ways (a bare "!", `TriangleAlert`, `Asterisk`, `Ban`) and none of them
 * held up against a container-shaped disc at badge size or justified its own shape, so
 * the colour carries that distinction alone now. `info` takes `FlagTriangleRight` —
 * a flag rather than a fault, since a finding is a claim about the design and not a
 * live reading, which is also why it does not reuse `saturated`'s `ArrowBigDownDash`.
 */
export const getFindingIcon = (severity: Severity): ResolvedIcon => {
  if (severity === "info")
    return buildBadgeIcon("flag-triangle-right", FlagTriangleRight as IconNode);
  return buildBadgeIcon("x", X as IconNode);
};

/**
 * The icon for an edge's MODE, which is drawn only when the mode is `async`.
 *
 * Sync gets nothing. It is the schema's default and the ordinary case, and an
 * icon on every edge of a design marks none of them — the same argument
 * `buildStatusBadges` makes for drawing no badge on a healthy node. Absence means
 * synchronous, which is one thing to learn instead of two.
 *
 * `RotateCwFadingClock`: a clock spinning ahead and fading out reads as time passing
 * unwatched, which is closer to what async means than `TimerOff`'s stopped clock was —
 * the request is still running, just not on the caller's own clock.
 */
export const buildAsyncIcon = (): ResolvedIcon =>
  buildBadgeIcon("rotate-cw-fading-clock", RotateCwFadingClock as IconNode);

/**
 * An async edge the caller WAITS on, which is a different fact from async.
 *
 * An hourglass rather than the fading clock: the clock says "this happens later
 * and nobody is holding on", and the whole point of `awaited` is that somebody
 * is. The solver agrees — an awaited edge widens the latency walk exactly as a
 * synchronous one does and can sit on the critical path.
 */
export const buildAwaitedIcon = (): ResolvedIcon =>
  buildBadgeIcon("hourglass", Hourglass as IconNode);

/**
 * The mark for a label that does not fit beside its line, and says its words on hover.
 *
 * A speech bubble with lines of text in it, because that is what the disc holds: what a
 * person wrote on the edge. `Tag` was the other candidate and says "a category", which a
 * label here is not.
 */
export const buildLabelIcon = (): ResolvedIcon =>
  buildBadgeIcon("message-square-text", MessageSquareText as IconNode);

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
 * draw.io draws a solid triangle for this and can afford to: its arrows also
 * DRAG to aim at an existing shape, so direction is genuinely half of what they
 * do. Ours only ever adds, in the one direction its dot already names.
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
