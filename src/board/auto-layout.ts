import { buildBalancedCoordinates } from "./brandes-koepf";
import { GRID_STEP, snapTo, snapUp } from "./grid";
import { getExtentSize } from "./node-frame";

import type { SnapStep } from "./grid";
import type { Design, Edge, EdgeRoute, LayoutHint } from "kzkt/design/design";

/**
 * A layered left-to-right placement for a design that arrived without one.
 *
 * **Why the importers need this at all.** `layout` is a sidecar (invariant 5),
 * so a design with none is valid and simulable — and `board/layout.ts` covers
 * the gap with `getFallbackPosition`, which puts every node in one row at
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
 * the datastores at the right-hand edge where a user expects them.
 *
 * **Properness.** An edge spanning more than one column is subdivided by BENDS,
 * one per column it crosses. A bend is an item in that column like any node: it
 * takes part in the ordering, and it takes a slot in the separation recurrence.
 * That is what reserves an edge a way THROUGH a column rather than leaving it to
 * find one afterwards, and it is Sugiyama's precondition rather than a
 * refinement of it. Without it a long edge between two nodes on the same row is
 * a straight line through whatever sits between them, and no router can help:
 * both stubs are horizontal, so the only free coordinate is where the middle segment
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
 * The evidence is in the scope-layered-layout note.
 *
 * **Two swimlanes, and the split is what the caller waits on.** Everything the
 * request path reaches synchronously sits on one spine; everything reachable
 * only by crossing an unawaited async edge drops to a swimlane below it. That is a
 * real distinction rather than a decoration — the top row is the latency budget,
 * the bottom row is work that happens after the answer went out — and it is the
 * same reading `Edge.awaited` already gives the solver.
 *
 * **The output is on the ladder, at the step it was asked for.** An arrange is
 * applied through `planMoves`, which snaps — and it used to snap each node on its
 * own, after this had fixed routes for the unsnapped positions. Two rows 223
 * apart then landed 192 apart at step 48 or 96 whenever their phase rounded them
 * inward, seven units INTO each other's drawn extent, and every route
 * described cards that had since moved. So the snap is here, before anything is
 * committed to: each separation is rounded UP to the step, the balanced
 * coordinate is rounded onto it, and the column pitch and swimlane offset with them.
 * What comes out is what gets applied, and the clearance it promises survives
 * the applying. scope-node-placement §3 and §7.
 */

/**
 * The air a layout leaves between what two nodes DRAW, and between two columns.
 *
 * Exported because `grow-node` places a card one of these away from another and used to
 * restate them, which is how the two came to disagree by 55 units while a docstring
 * claimed they were the same. One source, so a change here moves the click too.
 */
export const ROW_GAP = 24;
export const COLUMN_GAP = 96;

/**
 * A node's drawn extent, which is not its card: a name sits above it and a row of status
 * marks below, and a layout that reserved only the card would overlap both.
 *
 * `getExtentSize` rather than a second sum of the same parts — this file spelled it out
 * again, which is how `getLandingSpot` came to disagree with it about the same number.
 */
const nodeSize = getExtentSize;

/** The request path, and the swimlane under it. */
const REQUEST_PATH = 0;
const BACKGROUND = 1;

/**
 * An item occupying a slot in a column: a node, or one column's worth of an
 * edge that passes through.
 */
type Item = { kind: "node"; id: string } | { kind: "dummyNode"; edgeId: string; index: number };

const buildKey = (item: Item): string =>
  item.kind === "node" ? `n:${item.id}` : `b:${item.edgeId}:${String(item.index)}`;

/** A bend is a line, so it reserves a line. */
const getItemHeight = (item: Item, options: LayoutMetrics): number =>
  item.kind === "node" ? options.nodeSize.height : 0;

/**
 * Whether the caller waits on this edge, which is what keeps its target on the
 * spine.
 *
 * `awaited` is the whole reason this is not `mode === "sync"`: an async call the
 * caller genuinely blocks on is on the critical path, and Phase 7 made the
 * solver treat it that way. A layout that disagreed would put the node driving a
 * latency budget in the swimlane labelled "not the latency budget".
 */
const isWaitedOn = (edge: Edge): boolean => edge.mode !== "async" || edge.awaited === true;

const buildCallersByNode = (design: Design): Map<string, Edge[]> =>
  design.edges.reduce<Map<string, Edge[]>>(
    (byTarget, edge) =>
      byTarget.set(edge.to.nodeId, [...(byTarget.get(edge.to.nodeId) ?? []), edge]),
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
const buildRankByNode = (
  design: Design,
  callers: ReadonlyMap<string, Edge[]>,
): Map<string, number> => {
  const toDepth = (nodeId: string, seen: ReadonlySet<string>): number => {
    const reached = (callers.get(nodeId) ?? [])
      .map((edge) => edge.from.nodeId)
      .filter((caller) => !seen.has(caller));
    if (reached.length === 0) return 0;

    const next = new Set([...seen, nodeId]);
    return 1 + Math.max(...reached.map((caller) => toDepth(caller, next)));
  };

  return new Map(design.nodes.map((node) => [node.id, toDepth(node.id, new Set([node.id]))]));
};

/**
 * Which swimlane each node belongs to.
 *
 * A node is on the spine when some caller the request waits on is itself on the
 * spine; a node nothing calls starts one. Decided in depth order, which is
 * enough because an edge only ever runs from a lower depth to a higher one —
 * except around a cycle, where `buildRankByNode` has already cut one edge and this
 * reads the cut caller as undecided rather than looping.
 */
const buildSwimlaneByNode = (
  design: Design,
  callers: ReadonlyMap<string, Edge[]>,
  rankByNode: ReadonlyMap<string, number>,
): Map<string, number> => {
  const swimlanes = new Map<string, number>();

  [...design.nodes]
    .sort((left, right) => (rankByNode.get(left.id) ?? 0) - (rankByNode.get(right.id) ?? 0))
    .forEach((node) => {
      const inbound = callers.get(node.id) ?? [];
      const isOnRequestPath =
        inbound.length === 0 ||
        inbound.some(
          (edge) => isWaitedOn(edge) && swimlanes.get(edge.from.nodeId) === REQUEST_PATH,
        );

      swimlanes.set(node.id, isOnRequestPath ? REQUEST_PATH : BACKGROUND);
    });

  return swimlanes;
};

/**
 * Every edge as a chain of items from its source to its target, one per column.
 *
 * An edge spanning one column has no bends and contributes no items; anything
 * longer gets a bend in each column it crosses. An edge that runs BACKWARDS —
 * which a cut cycle produces — gets none either, since there are no columns
 * between its ends to pass through.
 */
const buildChainsByEdge = (
  design: Design,
  rankByNode: ReadonlyMap<string, number>,
): Map<string, Item[]> =>
  new Map(
    design.edges.map((edge) => {
      const rankDistance =
        (rankByNode.get(edge.to.nodeId) ?? 0) - (rankByNode.get(edge.from.nodeId) ?? 0);
      const dummyNodes = Array.from(
        { length: Math.max(0, rankDistance - 1) },
        (_, index): Item => ({
          kind: "dummyNode",
          edgeId: edge.id,
          index,
        }),
      );

      return [edge.id, dummyNodes];
    }),
  );

/** A node's place in its column, as a signed offset from the column's middle. */
const getCentredRow = (row: number, size: number): number => row - (size - 1) / 2;

/** Which items each item connects to, one layer either side. */
interface Links {
  before: Map<string, Item[]>;
  after: Map<string, Item[]>;
}

interface Placement {
  /** Every column's items, in the order they sit, keyed by swimlane and depth. */
  columns: Map<string, Item[]>;
  rankByKey: Map<string, number>;
  swimlaneByKey: Map<string, number>;
  links: Links;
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
  rankByNode: ReadonlyMap<string, number>,
  swimlanes: ReadonlyMap<string, number>,
  chains: ReadonlyMap<string, Item[]>,
): Placement => {
  const rankByKey = new Map<string, number>();
  const swimlaneByKey = new Map<string, number>();
  const order = new Map<string, number>();

  design.nodes.forEach((node, index) => {
    rankByKey.set(buildKey({ kind: "node", id: node.id }), rankByNode.get(node.id) ?? 0);
    swimlaneByKey.set(
      buildKey({ kind: "node", id: node.id }),
      swimlanes.get(node.id) ?? REQUEST_PATH,
    );
    order.set(buildKey({ kind: "node", id: node.id }), index);
  });

  design.edges.forEach((edge, edgeIndex) => {
    const from = rankByNode.get(edge.from.nodeId) ?? 0;
    // A bend belongs to the swimlane its edge is heading INTO: an edge crossing into
    // the async swimlane takes its detour there rather than through the spine.
    const swimlane = swimlanes.get(edge.to.nodeId) ?? REQUEST_PATH;

    (chains.get(edge.id) ?? []).forEach((dummyNode) => {
      rankByKey.set(
        buildKey(dummyNode),
        from + 1 + (dummyNode.kind === "dummyNode" ? dummyNode.index : 0),
      );
      swimlaneByKey.set(buildKey(dummyNode), swimlane);
      order.set(buildKey(dummyNode), design.nodes.length + edgeIndex);
    });
  });

  const items: Item[] = [
    ...design.nodes.map((node): Item => ({ kind: "node", id: node.id })),
    ...design.edges.flatMap((edge) => chains.get(edge.id) ?? []),
  ];

  const buildColumnKey = (item: Item): string =>
    `${String(swimlaneByKey.get(buildKey(item)) ?? REQUEST_PATH)}:${String(rankByKey.get(buildKey(item)) ?? 0)}`;

  const columns = items.reduce<Map<string, Item[]>>(
    (byKey, item) =>
      byKey.set(buildColumnKey(item), [...(byKey.get(buildColumnKey(item)) ?? []), item]),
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
    after.set(buildKey(left), [...(after.get(buildKey(left)) ?? []), right]);
    before.set(buildKey(right), [...(before.get(buildKey(right)) ?? []), left]);
  };

  design.edges.forEach((edge) => {
    const walk: Item[] = [
      { kind: "node", id: edge.from.nodeId },
      ...(chains.get(edge.id) ?? []),
      { kind: "node", id: edge.to.nodeId },
    ];
    walk.forEach((item, index) => {
      const previous = walk[index - 1];
      if (previous) link(previous, item);
    });
  });

  const place = new Map(
    [...columns.values()].flatMap((column) =>
      column.map((item, row): [string, number] => [
        buildKey(item),
        getCentredRow(row, column.length),
      ]),
    ),
  );

  const sweep = (towards: "before" | "after", deepestFirst: boolean): void => {
    const byDepth = [...columns.entries()].sort(
      ([, left], [, right]) =>
        ((rankByKey.get(buildKey(left[0] ?? { kind: "node", id: "" })) ?? 0) -
          (rankByKey.get(buildKey(right[0] ?? { kind: "node", id: "" })) ?? 0)) *
        (deepestFirst ? -1 : 1),
    );

    byDepth.forEach(([key, column]) => {
      const barycentre = (item: Item): number => {
        const neighbours = (towards === "before" ? before : after).get(buildKey(item)) ?? [];
        const seen = neighbours.flatMap((other) => {
          const at = place.get(buildKey(other));
          return at === undefined ? [] : [at];
        });
        return seen.length === 0
          ? (place.get(buildKey(item)) ?? 0)
          : seen.reduce((total, at) => total + at, 0) / seen.length;
      };

      const ordered = [...column].sort(
        (left, right) =>
          barycentre(left) - barycentre(right) ||
          (order.get(buildKey(left)) ?? 0) - (order.get(buildKey(right)) ?? 0),
      );

      columns.set(key, ordered);
      ordered.forEach((item, row) => place.set(buildKey(item), getCentredRow(row, ordered.length)));
    });
  };

  sweep("before", false);
  sweep("after", true);
  sweep("before", false);

  return { columns, rankByKey, swimlaneByKey, links: { before, after } };
};

/**
 * Where each item sits across its layer, per swimlane.
 *
 * The separation recurrence is what `brandes-koepf.ts` is given rather than what
 * this computes: packing each column independently is correct and produces a
 * staircase, because nothing then says that a chain of bends belongs on ONE
 * line. Alignment into blocks is what says it.
 *
 * **Run per swimlane**, because the two swimlanes are a design decision rather than a
 * consequence of the graph — the spine is what a caller waits on — and one pass
 * over both would let the boundary between them wander column by column. A
 * chain always lives in one swimlane (a bend takes the swimlane its edge is heading
 * into), so no block is split by doing it this way.
 *
 * Counts DOWN the screen; the caller negates once, because the board's axis runs
 * the maths way and `projection.ts` maps world `y` to `centerY − …`.
 */
const buildItemRowsIn = (
  swimlane: number,
  { columns, rankByKey, links }: Placement,
  options: LayoutMetrics,
): Map<string, number> => {
  const inSwimlane = [...columns.entries()].filter(([key]) =>
    key.startsWith(`${String(swimlane)}:`),
  );
  if (inSwimlane.length === 0) return new Map();

  const byDepth = [...inSwimlane].sort(
    ([, left], [, right]) => getRankOf(left, rankByKey) - getRankOf(right, rankByKey),
  );
  const keysIn = new Set(byDepth.flatMap(([, column]) => column.map(buildKey)));
  const buildSwimlaneLinks = (of: ReadonlyMap<string, Item[]>) =>
    new Map(
      [...of].flatMap(([key, items]) =>
        keysIn.has(key) ? [[key, items.map(buildKey).filter((other) => keysIn.has(other))]] : [],
      ),
    );

  const extents = new Map(
    byDepth.flatMap(([, column]) =>
      column.map((item) => [buildKey(item), getItemHeight(item, options)]),
    ),
  );
  const dummyNodes = new Set(
    byDepth.flatMap(([, column]) =>
      column.filter((item) => item.kind === "dummyNode").map((item) => buildKey(item)),
    ),
  );

  const placed = buildBalancedCoordinates({
    columns: byDepth.map(([, column]) => column.map(buildKey)),
    predecessors: buildSwimlaneLinks(links.before),
    successors: buildSwimlaneLinks(links.after),
    isDummyNode: (key) => dummyNodes.has(key),
    separation: (first, second) =>
      snapUp(
        ((extents.get(first) ?? 0) + (extents.get(second) ?? 0)) / 2 + options.rowGap,
        options.step,
      ),
  });

  /*
   * Onto the ladder. Every separation is a multiple of the step, so each pass
   * compacts to multiples of it — and a balanced coordinate is the mean of two
   * passes, which is a multiple of HALF the step. Rounding a half up can never
   * put two items closer than their separation: a whole and a half are never
   * exactly one separation apart, so the pair that rounds asymmetrically had
   * half a step of slack to give.
   */
  return new Map([...placed].map(([key, at]) => [key, snapTo(at, options.step)]));
};

/** A column's depth, taken off any member — they all share one. */
const getRankOf = (column: readonly Item[], rankByKey: ReadonlyMap<string, number>): number => {
  const [first] = column;
  return first ? (rankByKey.get(buildKey(first)) ?? 0) : 0;
};

/** What the recurrence needs to know about the things it is spacing. */
interface LayoutMetrics {
  nodeSize: { width: number; height: number };
  rowGap: number;
  columnGap: number;
  step: SnapStep;
}

export interface LayoutOptions {
  /** The ladder every position lands on. The grid's own step unless a gesture says otherwise. */
  step?: SnapStep;
  /** Clear space between two adjacent items in a column, before rounding. */
  rowGap?: number;
}

/** What `buildLayeredLayout` produces: positions for the nodes, routes for the rest. */
export interface LayeredLayout {
  layout: Record<string, LayoutHint>;
  /** Only for edges that needed bends; the others are left to the router. */
  routes: Record<string, EdgeRoute>;
}

export const buildLayeredLayout = (
  design: Design,
  { step = GRID_STEP, rowGap = ROW_GAP }: LayoutOptions = {},
): LayeredLayout => {
  const options: LayoutMetrics = { nodeSize: nodeSize(), rowGap, columnGap: COLUMN_GAP, step };
  const callers = buildCallersByNode(design);
  const rankByNode = buildRankByNode(design, callers);
  const swimlanes = buildSwimlaneByNode(design, callers, rankByNode);
  const chains = buildChainsByEdge(design, rankByNode);
  const { columns, rankByKey, swimlaneByKey, links } = placeItems(
    design,
    rankByNode,
    swimlanes,
    chains,
  );

  const columnPitch = snapUp(options.nodeSize.width + options.columnGap, step);
  const placement = { columns, rankByKey, swimlaneByKey, links };
  const down = new Map([
    ...buildItemRowsIn(REQUEST_PATH, placement, options),
    ...buildItemRowsIn(BACKGROUND, placement, options),
  ]);

  /*
   * Where the second swimlane starts, below everything on the spine.
   *
   * Measured from the drawn extents rather than counted in rows, because the
   * rows are no longer a constant apart — a column carrying three bends is
   * shorter than one carrying three cards.
   */
  const getSwimlaneBoundary = (swimlane: number, boundary: "top" | "bottom"): number => {
    const values = [...columns.entries()]
      .filter(([key]) => key.startsWith(`${String(swimlane)}:`))
      .flatMap(([, column]) =>
        column.map((item) => {
          const at = down.get(buildKey(item)) ?? 0;
          const half = getItemHeight(item, options) / 2;
          return boundary === "top" ? at - half : at + half;
        }),
      );
    return values.length === 0 ? 0 : Math[boundary === "top" ? "min" : "max"](...values);
  };

  const hasSecondSwimlane = [...columns.keys()].some((key) =>
    key.startsWith(`${String(BACKGROUND)}:`),
  );
  const swimlaneOffset = hasSecondSwimlane
    ? snapUp(
        getSwimlaneBoundary(REQUEST_PATH, "bottom") +
          options.rowGap -
          getSwimlaneBoundary(BACKGROUND, "top"),
        step,
      )
    : 0;

  const buildPosition = (item: Item): { x: number; y: number } => ({
    x: (rankByKey.get(buildKey(item)) ?? 0) * columnPitch,
    // Negated: the recurrence counts down the screen and world `y` counts up it.
    y: -(
      (down.get(buildKey(item)) ?? 0) +
      (swimlaneByKey.get(buildKey(item)) === BACKGROUND ? swimlaneOffset : 0)
    ),
  });

  const layout = Object.fromEntries(
    design.nodes.map((node) => [node.id, buildPosition({ kind: "node", id: node.id })]),
  );

  /*
   * A bend chain becomes the edge's own waypoints.
   *
   * The bends reserved the space; this is what makes the drawn line USE it. The
   * lane runs at each bend's row and the turns into and out of it happen in
   * the channels either side, which is why the first and last waypoint sit half
   * a column short of the bend's own x rather than on it — a waypoint on the
   * column line would put the turn inside the column it is passing through.
   */
  const routes = Object.fromEntries(
    design.edges.flatMap((edge) => {
      const dummyNodes = chains.get(edge.id) ?? [];
      if (dummyNodes.length === 0) return [];

      const points = dummyNodes.map(buildPosition);
      const first = points[0];
      const last = points[points.length - 1];
      if (!first || !last) return [];

      const waypoints = [
        { x: first.x - columnPitch / 2, y: first.y },
        ...points,
        { x: last.x + columnPitch / 2, y: last.y },
      ];

      return [[edge.id, { waypoints }] as const];
    }),
  );

  return { layout, routes };
};
