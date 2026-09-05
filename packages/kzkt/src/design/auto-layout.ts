import type { Design, Edge, EdgeRoute, LayoutHint } from "./design";

/**
 * A layered left-to-right placement for a design that arrived without one.
 *
 * **Why the importers need this at all.** `layout` is a sidecar (invariant 5),
 * so a design with none is valid and simulable — and `board/layout.ts` covers
 * the gap with `fallbackPosition`, which puts every node in one row at
 * `index × 240`. That function calls itself "a safety net rather than a layout
 * engine", acceptable "for a case that should stay rare, and visible enough to
 * notice if it stops being rare."
 *
 * It stopped being rare. Both importers emit no `layout`, so every imported
 * design was a single row — twelve services strung across 3000 world units,
 * which cannot be framed above the `shape` tier and reads as a list rather than
 * a system. The safety net stays exactly as it is; what changes is that an
 * importer no longer relies on it.
 *
 * ── The four phases, and why properness is one of them ──────────────
 *
 * **Depth from the sources.** A node's column is the longest path to it from a
 * node nothing calls, which is what makes a request flow left to right and puts
 * the datastores at the right-hand edge where a reader expects them.
 *
 * **Properness.** An edge spanning more than one column is subdivided by BENDS,
 * one per column it crosses. A bend is an item in that column like any node: it
 * takes part in the ordering, and it takes a slot in the separation recurrence.
 * That is what reserves an edge a way THROUGH a column rather than leaving it to
 * find one afterwards, and it is Sugiyama's precondition rather than a
 * refinement of it. Without it a long edge between two nodes on the same row is
 * a straight line through whatever sits between them, and no router can help:
 * both stubs are horizontal, so the only free coordinate is where the middle run
 * sits, and no value of it lifts the horizontal legs off that row.
 *
 * **Ordering.** Barycentre sweeps, over items rather than nodes — which is the
 * other half of what bends buy, since a long edge now has a position in every
 * column it crosses and can be ordered against the nodes there.
 *
 * **Coordinates.** Column from the depth; row from a separation recurrence over
 * each item's DRAWN extent. There is deliberately no row-spacing constant: the
 * gap between two items is `(h₁ + h₂) / 2 + gap`, so a node reserves what it
 * draws and a bend reserves a line. A constant is only correct when every item
 * is the same size, and a bend is not the size of a card.
 * `docs/scoping/scope-layered-layout.md`
 *
 * **Two bands, and the split is what the caller waits on.** Everything the
 * request path reaches synchronously sits on one spine; everything reachable
 * only by crossing an unawaited async edge drops to a band below it. That is a
 * real distinction rather than a decoration — the top row is the latency budget,
 * the bottom row is work that happens after the answer went out — and it is the
 * same reading `Edge.awaited` already gives the solver.
 */

/**
 * What the drawing is made of, so the layout can size what it reserves.
 *
 * `nodeSize` is a node's DRAWN extent, which is not its card: on the board a
 * name sits above the card and a row of status marks below it, and a layout
 * that reserved only the card would overlap them. The package cannot import
 * `board/node-frame.ts` to ask, so the caller tells it — and the default is the
 * board's own answer, which is what keeps a CLI-side import looking like the
 * app's.
 */
export interface LayeredLayoutOptions {
  /** A node's drawn extent, everything it puts on the board included. */
  nodeSize: { width: number; height: number };
  /** Clear space between two adjacent items in a column. */
  rowGap: number;
  /** Clear space between one column's right edge and the next column's left. */
  columnGap: number;
}

/** 192 × 120 of card, 26 of name above it, 29 of status marks below. */
export const DEFAULT_LAYOUT_OPTIONS: LayeredLayoutOptions = {
  nodeSize: { width: 192, height: 175 },
  rowGap: 24,
  columnGap: 96,
};

/** The spine, and the band under it. */
const SPINE = 0;
const AFTER_THE_ANSWER = 1;

/**
 * An item occupying a slot in a column: a node, or one column's worth of an
 * edge that passes through.
 */
type Item = { kind: "node"; id: string } | { kind: "bend"; edgeId: string; index: number };

const itemKey = (item: Item): string =>
  item.kind === "node" ? `n:${item.id}` : `b:${item.edgeId}:${String(item.index)}`;

/** A bend is a line, so it reserves a line. */
const extentOf = (item: Item, options: LayeredLayoutOptions): number =>
  item.kind === "node" ? options.nodeSize.height : 0;

/**
 * Whether the caller waits on this edge, which is what keeps its target on the
 * spine.
 *
 * `awaited` is the whole reason this is not `mode === "sync"`: an async call the
 * caller genuinely blocks on is on the critical path, and Phase 7 made the
 * solver treat it that way. A layout that disagreed would put the node driving a
 * latency budget in the band labelled "not the latency budget".
 */
const isWaitedOn = (edge: Edge): boolean => edge.mode !== "async" || edge.awaited === true;

const callersByNode = (design: Design): Map<string, Edge[]> =>
  design.edges.reduce<Map<string, Edge[]>>(
    (byTarget, edge) => byTarget.set(edge.to.node, [...(byTarget.get(edge.to.node) ?? []), edge]),
    new Map(),
  );

/**
 * How far each node sits from a source, by longest path.
 *
 * Longest rather than shortest, because a service reached both directly and
 * through a chain belongs after the chain — placing it at its shortest depth
 * draws its own inbound edge backwards. Cycles are real in a trace (a retry
 * loop, a service calling itself through a queue), so the walk carries the set
 * it has already visited on this path and stops rather than recursing forever.
 */
const depthByNode = (design: Design, callers: ReadonlyMap<string, Edge[]>): Map<string, number> => {
  const toDepth = (nodeId: string, seen: ReadonlySet<string>): number => {
    const reached = (callers.get(nodeId) ?? [])
      .map((edge) => edge.from.node)
      .filter((caller) => !seen.has(caller));
    if (reached.length === 0) return 0;

    const next = new Set([...seen, nodeId]);
    return 1 + Math.max(...reached.map((caller) => toDepth(caller, next)));
  };

  return new Map(design.nodes.map((node) => [node.id, toDepth(node.id, new Set([node.id]))]));
};

/**
 * Which band each node belongs to.
 *
 * A node is on the spine when some caller the request waits on is itself on the
 * spine; a node nothing calls starts one. Decided in depth order, which is
 * enough because an edge only ever runs from a lower depth to a higher one —
 * except around a cycle, where `depthByNode` has already cut one edge and this
 * reads the cut caller as undecided rather than looping.
 */
const bandByNode = (
  design: Design,
  callers: ReadonlyMap<string, Edge[]>,
  depths: ReadonlyMap<string, number>,
): Map<string, number> => {
  const bands = new Map<string, number>();

  [...design.nodes]
    .sort((left, right) => (depths.get(left.id) ?? 0) - (depths.get(right.id) ?? 0))
    .forEach((node) => {
      const inbound = callers.get(node.id) ?? [];
      const isOnSpine =
        inbound.length === 0 ||
        inbound.some((edge) => isWaitedOn(edge) && bands.get(edge.from.node) === SPINE);

      bands.set(node.id, isOnSpine ? SPINE : AFTER_THE_ANSWER);
    });

  return bands;
};

/**
 * Every edge as a chain of items from its source to its target, one per column.
 *
 * An edge spanning one column has no bends and contributes no items; anything
 * longer gets a bend in each column it crosses. An edge that runs BACKWARDS —
 * which a cut cycle produces — gets none either, since there are no columns
 * between its ends to pass through.
 */
const chainsByEdge = (design: Design, depths: ReadonlyMap<string, number>): Map<string, Item[]> =>
  new Map(
    design.edges.map((edge) => {
      const span = (depths.get(edge.to.node) ?? 0) - (depths.get(edge.from.node) ?? 0);
      const bends = Array.from({ length: Math.max(0, span - 1) }, (_, index): Item => ({
        kind: "bend",
        edgeId: edge.id,
        index,
      }));

      return [edge.id, bends];
    }),
  );

/** A node's place in its column, as a signed offset from the column's middle. */
const centred = (row: number, size: number): number => row - (size - 1) / 2;

interface Placement {
  /** Every column's items, in the order they sit, keyed by band and depth. */
  columns: Map<string, Item[]>;
  depthOf: Map<string, number>;
  bandOf: Map<string, number>;
}

/**
 * The columns, each ordered so its items sit near the ones they connect to.
 *
 * The barycentre sweep every layered drawing uses, over ITEMS: a node's place in
 * its column is the mean place of its neighbours in the column beside it, and a
 * bend's neighbours are the two items either side of it in its own edge's chain.
 * Forwards on the callers, back on the targets, forwards once more — three
 * sweeps rather than a convergence test, because the result goes into a document
 * and has to be the same every time.
 *
 * Document order breaks every tie, so a design with no edges at all comes out in
 * the order it was written.
 */
const placeItems = (
  design: Design,
  depths: ReadonlyMap<string, number>,
  bands: ReadonlyMap<string, number>,
  chains: ReadonlyMap<string, Item[]>,
): Placement => {
  const depthOf = new Map<string, number>();
  const bandOf = new Map<string, number>();
  const order = new Map<string, number>();

  design.nodes.forEach((node, index) => {
    depthOf.set(itemKey({ kind: "node", id: node.id }), depths.get(node.id) ?? 0);
    bandOf.set(itemKey({ kind: "node", id: node.id }), bands.get(node.id) ?? SPINE);
    order.set(itemKey({ kind: "node", id: node.id }), index);
  });

  design.edges.forEach((edge, edgeIndex) => {
    const from = depths.get(edge.from.node) ?? 0;
    // A bend belongs to the band its edge is heading INTO: an edge crossing into
    // the async band takes its detour there rather than through the spine.
    const band = bands.get(edge.to.node) ?? SPINE;

    (chains.get(edge.id) ?? []).forEach((bend) => {
      depthOf.set(itemKey(bend), from + 1 + (bend.kind === "bend" ? bend.index : 0));
      bandOf.set(itemKey(bend), band);
      order.set(itemKey(bend), design.nodes.length + edgeIndex);
    });
  });

  const items: Item[] = [
    ...design.nodes.map((node): Item => ({ kind: "node", id: node.id })),
    ...design.edges.flatMap((edge) => chains.get(edge.id) ?? []),
  ];

  const columnKey = (item: Item): string =>
    `${String(bandOf.get(itemKey(item)) ?? SPINE)}:${String(depthOf.get(itemKey(item)) ?? 0)}`;

  const columns = items.reduce<Map<string, Item[]>>(
    (byKey, item) => byKey.set(columnKey(item), [...(byKey.get(columnKey(item)) ?? []), item]),
    new Map(),
  );

  /*
   * Adjacency over items, not nodes.
   *
   * A proper edge joins its two endpoints; a subdivided one joins each
   * consecutive pair of its chain. Reading it this way is the other half of what
   * bends buy — a long edge now has a position in every column it crosses, so it
   * can be ordered against what is there instead of jumping over it.
   */
  const before = new Map<string, Item[]>();
  const after = new Map<string, Item[]>();
  const link = (left: Item, right: Item) => {
    after.set(itemKey(left), [...(after.get(itemKey(left)) ?? []), right]);
    before.set(itemKey(right), [...(before.get(itemKey(right)) ?? []), left]);
  };

  design.edges.forEach((edge) => {
    const walk: Item[] = [
      { kind: "node", id: edge.from.node },
      ...(chains.get(edge.id) ?? []),
      { kind: "node", id: edge.to.node },
    ];
    walk.forEach((item, index) => {
      const previous = walk[index - 1];
      if (previous) link(previous, item);
    });
  });

  const place = new Map(
    [...columns.values()].flatMap((column) =>
      column.map((item, row): [string, number] => [itemKey(item), centred(row, column.length)]),
    ),
  );

  const sweep = (towards: "before" | "after", deepestFirst: boolean): void => {
    const byDepth = [...columns.entries()].sort(
      ([, left], [, right]) =>
        ((depthOf.get(itemKey(left[0] ?? { kind: "node", id: "" })) ?? 0) -
          (depthOf.get(itemKey(right[0] ?? { kind: "node", id: "" })) ?? 0)) *
        (deepestFirst ? -1 : 1),
    );

    byDepth.forEach(([key, column]) => {
      const barycentre = (item: Item): number => {
        const neighbours = (towards === "before" ? before : after).get(itemKey(item)) ?? [];
        const seen = neighbours.flatMap((other) => {
          const at = place.get(itemKey(other));
          return at === undefined ? [] : [at];
        });
        return seen.length === 0
          ? (place.get(itemKey(item)) ?? 0)
          : seen.reduce((total, at) => total + at, 0) / seen.length;
      };

      const ordered = [...column].sort(
        (left, right) =>
          barycentre(left) - barycentre(right) ||
          (order.get(itemKey(left)) ?? 0) - (order.get(itemKey(right)) ?? 0),
      );

      columns.set(key, ordered);
      ordered.forEach((item, row) => place.set(itemKey(item), centred(row, ordered.length)));
    });
  };

  sweep("before", false);
  sweep("after", true);
  sweep("before", false);

  return { columns, depthOf, bandOf };
};

/**
 * Where each item sits down the column, from the separation recurrence.
 *
 * `y(i+1) − y(i) ≥ (h(i) + h(i+1)) / 2 + gap`, taken as an equality because the
 * column is being packed rather than solved. Counts DOWN the screen; the caller
 * negates once, because the board's axis runs the maths way and `projection.ts`
 * maps world `y` to `centerY − …`.
 */
const downTheColumn = (column: readonly Item[], options: LayeredLayoutOptions): number[] => {
  const offsets = column.reduce<number[]>((running, item, index) => {
    const previous = column[index - 1];
    if (!previous) return [0];

    const gap = (extentOf(previous, options) + extentOf(item, options)) / 2 + options.rowGap;
    return [...running, (running[index - 1] ?? 0) + gap];
  }, []);

  const first = column[0];
  const last = column[column.length - 1];
  if (!first || !last) return offsets;

  // Centred on the column's own drawn middle, so a wide fan sits either side of
  // whatever caused it rather than hanging below it.
  const top = (offsets[0] ?? 0) - extentOf(first, options) / 2;
  const bottom = (offsets[offsets.length - 1] ?? 0) + extentOf(last, options) / 2;
  const middle = (top + bottom) / 2;

  return offsets.map((offset) => offset - middle);
};

/** What `layeredLayout` produces: positions for the nodes, routes for the rest. */
export interface LayeredLayout {
  layout: Record<string, LayoutHint>;
  /** Only for edges that needed bends; the others are left to the router. */
  routes: Record<string, EdgeRoute>;
}

export const layeredLayout = (
  design: Design,
  options: LayeredLayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): LayeredLayout => {
  const callers = callersByNode(design);
  const depths = depthByNode(design, callers);
  const bands = bandByNode(design, callers, depths);
  const chains = chainsByEdge(design, depths);
  const { columns, depthOf, bandOf } = placeItems(design, depths, bands, chains);

  const columnPitch = options.nodeSize.width + options.columnGap;
  const down = new Map<string, number>();
  columns.forEach((column) => {
    downTheColumn(column, options).forEach((offset, row) => {
      const item = column[row];
      if (item) down.set(itemKey(item), offset);
    });
  });

  /*
   * Where the second band starts, below everything on the spine.
   *
   * Measured from the drawn extents rather than counted in rows, because the
   * rows are no longer a constant apart — a column carrying three bends is
   * shorter than one carrying three cards.
   */
  const reach = (band: number, edge: "top" | "bottom"): number => {
    const values = [...columns.entries()]
      .filter(([key]) => key.startsWith(`${String(band)}:`))
      .flatMap(([, column]) =>
        column.map((item) => {
          const at = down.get(itemKey(item)) ?? 0;
          const half = extentOf(item, options) / 2;
          return edge === "top" ? at - half : at + half;
        }),
      );
    return values.length === 0 ? 0 : Math[edge === "top" ? "min" : "max"](...values);
  };

  const hasSecondBand = [...columns.keys()].some((key) =>
    key.startsWith(`${String(AFTER_THE_ANSWER)}:`),
  );
  const bandOffset = hasSecondBand
    ? reach(SPINE, "bottom") + options.rowGap - reach(AFTER_THE_ANSWER, "top")
    : 0;

  const at = (item: Item): { x: number; y: number } => ({
    x: (depthOf.get(itemKey(item)) ?? 0) * columnPitch,
    // Negated: the recurrence counts down the screen and world `y` counts up it.
    y: -(
      (down.get(itemKey(item)) ?? 0) +
      (bandOf.get(itemKey(item)) === AFTER_THE_ANSWER ? bandOffset : 0)
    ),
  });

  const layout = Object.fromEntries(
    design.nodes.map((node) => [node.id, at({ kind: "node", id: node.id })]),
  );

  /*
   * A bend chain becomes the edge's own waypoints.
   *
   * The bends reserved the space; this is what makes the drawn line USE it. The
   * corridor runs at each bend's row and the turns into and out of it happen in
   * the channels either side, which is why the first and last waypoint sit half
   * a column short of the bend's own x rather than on it — a waypoint on the
   * column line would put the turn inside the column it is passing through.
   */
  const routes = Object.fromEntries(
    design.edges.flatMap((edge) => {
      const bends = chains.get(edge.id) ?? [];
      if (bends.length === 0) return [];

      const points = bends.map(at);
      const first = points[0];
      const last = points[points.length - 1];
      if (!first || !last) return [];

      const via = [
        { x: first.x - columnPitch / 2, y: first.y },
        ...points,
        { x: last.x + columnPitch / 2, y: last.y },
      ];

      return [[edge.id, { via }] as const];
    }),
  );

  return { layout, routes };
};
