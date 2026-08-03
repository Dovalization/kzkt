import {
  Boxes,
  CircleAlert,
  Cloud,
  Copy,
  CornerDownRight,
  Database,
  DatabaseZap,
  Gauge,
  Hourglass,
  Layers,
  PowerOff,
  Radio,
  Scale,
  Server,
  Target,
  Timer,
  TrendingDown,
  TriangleAlert,
  Users,
} from "lucide";
import { type Container, Graphics } from "pixi.js";

import { ERROR_FLOOR } from "@/engine/format";

import { PALETTE, STATUS_COLOUR } from "./palette";

import type { Point } from "@/engine/projection";
import type { Archetype, ComponentDef, NodeState, NodeStatus } from "@/engine/schema";

/**
 * What a node IS, as a mark rather than a word.
 *
 * `ComponentDef.icon` has been set on every component in the registry since
 * Phase 0 — `server`, `cache`, `client`, `database` — and rendered nowhere. The
 * board named a component only in its caption, so a glance told you how loaded
 * something was and not what it was.
 *
 * ── Why `lucide` and not `lucide-react` ──────────────────────
 *
 * Same icons, same project, same family as the chrome — which is the whole
 * point of not picking a second set. The board is a Pixi canvas, so a React
 * component cannot be drawn into it; what is needed is the geometry, and the
 * vanilla package exports exactly that as a documented API. `lucide-react` has
 * it too, as `__iconNode` inside `dist/esm/icons/*.mjs`, but that is a deep
 * import into a build directory with no exports map to promise it stays.
 *
 * Tree-shaken to the icons named above rather than the 2,006 available.
 *
 * ── Why the SVG round trip ───────────────────────────────────
 *
 * `Graphics.svg()` parses an SVG fragment, and an `IconNode` is already
 * `[tag, attrs]` pairs — so serialising one back to markup is a dozen lines
 * against writing an interpreter for `rect`, `line`, `circle`, `polyline`,
 * `ellipse` and `path` by hand. Pixi does that work already.
 *
 * ── Why this can be screen space now ─────────────────────────
 *
 * Icons draw axis-aligned at a uniform scale, which is what the square-on
 * camera bought. Under the pitched camera each one would have had to be a
 * textured quad leaning with the face, or it would have read as a sticker
 * floating above the board.
 */

/** Lucide draws on a 24×24 grid, centred on (12, 12). */
const LUCIDE_VIEWBOX = 24;

type IconNode = readonly (readonly [string, Record<string, string | number>])[];

/**
 * Two things lucide leaves to its `<svg>` root and Pixi will not infer.
 *
 * A lucide icon node carries geometry and nothing else — the family sets
 * `fill="none" stroke="currentColor" stroke-width="2"` once, on the root, and
 * every element inherits it. Pixi's parser resolves paint per element and
 * SVG's default fill is BLACK, so handed the geometry alone it drew each icon
 * as a black silhouette, which on a dark node face is an invisible icon that
 * still costs a draw call. Found by looking: the marks were there and unlit.
 *
 * `currentColor` means nothing outside a document either, so the colour is
 * baked in — which is why the cache is keyed on it as well as on the name.
 */
const paint = (colour: number): string =>
  `fill="none" stroke="#${colour.toString(16).padStart(6, "0")}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

const toSvg = (node: IconNode, colour: number): string => {
  const elements = node
    .map(([tag, attrs]) => {
      const written = Object.entries(attrs)
        // `key` is React's, not SVG's, and Pixi's parser has no use for it.
        .filter(([name]) => name !== "key")
        .map(([name, value]) => `${name}="${String(value)}"`)
        .join(" ");
      return `<${tag} ${written} ${paint(colour)} />`;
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

const svgFor = (name: string, node: IconNode, colour: number): string => {
  const key = `${name}:${colour.toString(16)}`;
  const cached = svgCache.get(key);
  if (cached !== undefined) return cached;

  const svg = toSvg(node, colour);
  svgCache.set(key, svg);
  return svg;
};

/**
 * The seven archetypes, and what each one is.
 *
 * `datastore` is a cylinder because that is the one shape nobody has to be
 * taught, and `cache` is the same cylinder with a bolt — which is the right
 * relationship rather than a near-miss: a cache IS a store, just a fast one in
 * front of another. The obvious lightning bolt alone is unavailable anyway,
 * because lucide's `zap` compresses its arc flags — `a1.5 1.5 0 00-2.474` packs
 * two single-digit flags as `00` — and Pixi's path parser calls that malformed.
 *
 * `queue` and `stream` are deliberately different: one holds things until
 * somebody takes them, the other hands the same thing to everyone.
 *
 * Shape count is a real constraint at eighteen pixels. `memory-stick` was the
 * first replacement for `zap` and draws eleven, which at this size is a smudge.
 */
const BY_ARCHETYPE: Record<Archetype, { name: string; node: IconNode }> = {
  client: { name: "users", node: Users as IconNode },
  proxy: { name: "cloud", node: Cloud as IconNode },
  service: { name: "server", node: Server as IconNode },
  datastore: { name: "database", node: Database as IconNode },
  cache: { name: "database-zap", node: DatabaseZap as IconNode },
  queue: { name: "layers", node: Layers as IconNode },
  stream: { name: "radio", node: Radio as IconNode },
};

/**
 * What the registry's own `icon` field names.
 *
 * Consulted first so the field means something, and backed by archetype so it
 * cannot leave a node blank: `icon` is a free string, and a contributor writing
 * `icon: elasticsearch` should still get the mark for whatever archetype they
 * picked. That is invariant 9 applied to the board — contributors choose an
 * archetype and behaviour follows from it.
 */
const BY_ICON: Record<string, { name: string; node: IconNode }> = {
  users: BY_ARCHETYPE.client,
  client: BY_ARCHETYPE.client,
  cloud: BY_ARCHETYPE.proxy,
  proxy: BY_ARCHETYPE.proxy,
  server: BY_ARCHETYPE.service,
  service: BY_ARCHETYPE.service,
  database: BY_ARCHETYPE.datastore,
  datastore: BY_ARCHETYPE.datastore,
  cache: BY_ARCHETYPE.cache,
  "database-zap": BY_ARCHETYPE.cache,
  queue: BY_ARCHETYPE.queue,
  layers: BY_ARCHETYPE.queue,
  stream: BY_ARCHETYPE.stream,
  radio: BY_ARCHETYPE.stream,
  boxes: { name: "boxes", node: Boxes as IconNode },
};

/**
 * Icons as pooled display objects, not shapes in the shared context.
 *
 * The obvious version — transform the shared `Graphics` and call `.svg()` — does
 * not work, and the reason is worth writing down because nothing says so. Pixi's
 * SVG parser handles `path`, `circle`, `rect`, `line`, `ellipse`, `polyline`
 * and `polygon`, treats `<g>` as a pass-through, and has **no transform support
 * anywhere**: not the `transform` attribute, and not the context's own
 * `translateTransform`/`scaleTransform`, which it ignores. Geometry lands in the
 * icon's own 24-unit space at the canvas origin.
 *
 * Transforming the geometry by hand is not an option either — lucide leans on
 * `path`, and moving path data means parsing and rewriting `d`.
 *
 * A display object has a transform the renderer applies after the fact, which
 * is a different mechanism and does work. So each node owns a `Graphics` built
 * once from its markup and repositioned per frame — the same pooling
 * `drawLabels` uses for `Text`, for the same reason: rebuilding it per frame
 * would reparse the SVG sixty times a second.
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
 * What to draw for a node, or nothing. Per drawable, and carrying its own
 * colour — the status mark is tinted by the status it reports, where the type
 * mark is one colour for the whole board.
 */
export interface ResolvedGlyph {
  name: string;
  node: IconNode;
  colour: number;
}

/** One mark to draw: what it is, where, and how big. */
export interface GlyphPlacement {
  /**
   * Which mark on the node this is. Anything stable per node — a fixed name for the
   * type mark, the row index for a body figure.
   *
   * Part of the pool key, so a card carrying five marks keeps five `Graphics` and
   * does not rebuild them when one row's figure changes.
   */
  slot: string;
  glyph: ResolvedGlyph;
  centre: Point;
  radius: number;
}

/**
 * Draw a set of marks per node, pooled across frames.
 *
 * Takes placements rather than one glyph per node, because a card's body is a column
 * of figures each with its own mark — five on a busy node. The single-glyph callers
 * pass a one-element array, which is why there is one implementation of the eviction
 * and rebuild logic rather than two that drift.
 */
export const drawGlyphs = (
  container: Container,
  pool: Map<string, PooledIcon>,
  drawables: readonly DrawableLike[],
  placementsFor: (drawable: DrawableLike) => readonly GlyphPlacement[],
): void => {
  const wanted = new Map<string, GlyphPlacement>();
  drawables.forEach((drawable) => {
    placementsFor(drawable).forEach((placement) => {
      wanted.set(`${drawable.id}\u0000${placement.slot}`, placement);
    });
  });

  // A mark that resolves to nothing has to be EVICTED, not merely skipped: a node
  // recovering from `saturated` to `healthy` keeps its id, and a pooled `Graphics`
  // left in the container would go on drawing the mark for a status it no longer has.
  // Same for a row whose figure has gone quiet.
  [...pool.entries()].forEach(([id, entry]) => {
    if (wanted.has(id)) return;
    container.removeChild(entry.graphics);
    entry.graphics.destroy();
    pool.delete(id);
  });

  [...wanted.entries()].forEach(([id, { glyph, centre, radius }]) => {
    const key = `${glyph.name}:${glyph.colour.toString(16)}`;
    const existing = pool.get(id);

    // A slot whose mark changed keeps its key and needs new geometry.
    if (existing && existing.key !== key) {
      container.removeChild(existing.graphics);
      existing.graphics.destroy();
      pool.delete(id);
    }

    const built =
      pool.get(id)?.graphics ?? buildIcon(key, svgFor(glyph.name, glyph.node, glyph.colour));
    if (!built) return;

    const entry = pool.get(id) ?? { key, graphics: built };

    if (!pool.has(id)) {
      // Lucide centres on (12, 12) of its 24-unit grid; the pivot is what lets
      // `position` mean the middle of the mark rather than its top-left.
      entry.graphics.pivot.set(LUCIDE_VIEWBOX / 2, LUCIDE_VIEWBOX / 2);
      container.addChild(entry.graphics);
      pool.set(id, entry);
    }

    entry.graphics.position.set(centre.x, centre.y);
    entry.graphics.scale.set((radius * 2) / LUCIDE_VIEWBOX);
  });
};

/** What `drawTypeIcons` needs of a node, which is less than a `DrawableNode`. */
export interface DrawableLike {
  id: string;
  position: Point;
  component: ComponentDef | undefined;
  state: NodeState | undefined;
}

/**
 * The mark on the toggle, which does two jobs with one glyph.
 *
 * When a node is worth flagging it shows WHAT — an hourglass, a falling line, a
 * warning triangle, a killed switch. Four silhouettes rather than four hues,
 * because hue was not enough: measured against a deuteranope response `healthy`
 * and `saturated` are three luminance apart, so fine and on fire were arriving in
 * the weakest channel left.
 *
 * Otherwise it shows a chevron, because there is still a control there and an
 * empty slot would not say so. `idle` and `healthy` earn no warning — badging the
 * default marks every node in a working design, which is the same as marking none.
 *
 * An OPEN card always shows the chevron, pointing up. Once the body is visible the
 * status is written out in words below, so the glyph's job narrows to "close me".
 * `zap` would have been the obvious mark for `down` and is unavailable: its path
 * compresses arc flags, which Pixi's parser calls malformed — the same trap that
 * makes `cache` draw `database-zap`.
 */
const BY_STATUS: Partial<Record<NodeStatus, { name: string; node: IconNode }>> = {
  queueing: { name: "hourglass", node: Hourglass as IconNode },
  shedding: { name: "trending-down", node: TrendingDown as IconNode },
  saturated: { name: "triangle-alert", node: TriangleAlert as IconNode },
  down: { name: "power-off", node: PowerOff as IconNode },
};

/**
 * The corner badge: the one mark that says something is wrong here.
 *
 * Priority-ordered, because a node can be several of these at once and the corner
 * holds one. A notable status outranks a bare failure rate: `saturated` tells you
 * WHY the errors are happening, where `failing` only tells you that they are.
 *
 * Absent for a healthy node, which is the whole point — a badge on every node in a
 * working design marks none of them.
 */
export const badgeGlyphFor = (drawable: DrawableLike): ResolvedGlyph | undefined => {
  const { state } = drawable;
  if (!state) return undefined;

  const notable = BY_STATUS[state.status];
  if (notable) return { ...notable, colour: PALETTE.errorGlyph };

  return state.errorRate >= ERROR_FLOOR
    ? { name: "circle-alert", node: CircleAlert as IconNode, colour: PALETTE.errorGlyph }
    : undefined;
};

/** The disc behind the badge, coloured by what put it there. */
export const badgeColourFor = (state: NodeState | undefined): number | undefined => {
  if (!state) return undefined;
  if (BY_STATUS[state.status]) return STATUS_COLOUR[state.status];

  return state.errorRate >= ERROR_FLOOR ? PALETTE.error : undefined;
};

/**
 * The type mark for a node, as a resolver.
 *
 * `colour` is closed over rather than taken per drawable: what a node IS does
 * not change with how it is doing, so the whole board draws these in one tint.
 */
export const typeGlyphFor =
  (colour: number) =>
  (drawable: DrawableLike): ResolvedGlyph | undefined => {
    const { component } = drawable;
    if (!component) return undefined;

    const icon = BY_ICON[component.icon ?? ""] ?? BY_ARCHETYPE[component.archetype];
    return { ...icon, colour };
  };

/**
 * The mark beside each figure in a card's body.
 *
 * Chosen so a card is scannable WITHOUT reading it — the shape of the column tells you
 * what kind of node this is and whether anything is wrong, before any word resolves.
 * The words stay, because a glyph on this canvas has nothing to ask: the board is Pixi
 * and the HTML overlay that could have carried a tooltip was removed.
 *
 * Reusing marks the board already draws where the meaning is the same: `TriangleAlert`
 * and `TrendingDown` are the status glyphs for shedding and saturation, so a fault row
 * carries the same shape the badge below the card would.
 */
export const FIGURE_GLYPH: Record<string, IconNode> = {
  // `Copy`, which is two offset rectangles — the same idea the replica stack behind the
  // card draws, so the mark and the stack say "there are several of these" the same way.
  replicas: Copy as IconNode,
  headroom: Gauge as IconNode,
  p99: Timer as IconNode,
  waiting: CornerDownRight as IconNode,
  "hit rate": Target as IconNode,
  skew: Scale as IconNode,
  errors: TriangleAlert as IconNode,
  shed: TrendingDown as IconNode,
  queued: Layers as IconNode,
  backlog: Hourglass as IconNode,
};

/**
 * The mark for one body row, or nothing if the label has none.
 *
 * The status row takes its glyph from the status, so a saturated card's first row
 * carries the same shape as the badge below the card — one idea, said twice, rather
 * than two marks a reader has to reconcile.
 */
export const rowGlyphFor = (row: {
  label: string;
  status?: NodeStatus;
  failing?: boolean;
}): ResolvedGlyph | undefined => {
  if (row.status) {
    // The same priority `badgeGlyphFor` uses, so the status row and the badge below the
    // card cannot show different shapes for one state — a notable status first, then a
    // bare failure. Without the second arm a failing CLIENT had no mark on its status
    // row while the badge under the same card had one: `status` stays `healthy` when a
    // dependency is rejecting everything, and `BY_STATUS` has no entry for healthy.
    const notable = BY_STATUS[row.status];
    if (notable) return { ...notable, colour: STATUS_COLOUR[row.status] };

    return row.failing
      ? { name: "circle-alert", node: CircleAlert as IconNode, colour: PALETTE.error }
      : undefined;
  }

  const node = FIGURE_GLYPH[row.label];
  return node ? { name: row.label, node, colour: PALETTE.labelDim } : undefined;
};

/**
 * The mark for one entry in the consequence band.
 *
 * The status mark takes the same shape `BY_STATUS` gives the card's status row, so the
 * row and the mark cannot show different glyphs for one state. A fault takes its
 * `FIGURE_GLYPH`, which is the same shape the figure had while it was still a body row —
 * so moving the faults out here changed where they are drawn and not what they look like.
 *
 * `errorGlyph` for all of them, because these are knocked OUT of a coloured disc rather
 * than drawn on the board: the disc carries the severity and the glyph carries the kind.
 */
export const markGlyphFor = (mark: {
  label: string;
  status?: NodeStatus;
  failing?: boolean;
}): ResolvedGlyph | undefined => {
  if (mark.status) {
    const notable = BY_STATUS[mark.status];
    if (notable) return { ...notable, colour: PALETTE.errorGlyph };

    return mark.failing
      ? { name: "circle-alert", node: CircleAlert as IconNode, colour: PALETTE.errorGlyph }
      : undefined;
  }

  const node = FIGURE_GLYPH[mark.label];
  return node ? { name: mark.label, node, colour: PALETTE.errorGlyph } : undefined;
};
