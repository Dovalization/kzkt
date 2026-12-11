/**
 * Coordinates for a layered drawing, along the axis the columns run across.
 * The paper says "layer" where this file says "column".
 *
 * Brandes and Köpf, _Fast and Simple Horizontal Coordinate Assignment_ (GD
 * 2001), which is the standard final phase of Sugiyama's framework. Its idea in
 * one line: align each item with a neighbour in the layer before it so that
 * chains become BLOCKS, then compact the blocks — every member of a block gets
 * one coordinate, so the edges inside it are drawn straight.
 *
 * That is what a long edge needs. `auto-layout.ts` subdivides an edge spanning
 * several layers into bends, one per layer; a run of bends is a chain, so it
 * becomes one block and the edge comes out straight instead of stepping once
 * per layer.
 *
 * ## The two flaws it shipped with
 *
 * Brandes, Walter and Zink, _Erratum_ (arXiv 2008.01252, 2020), both in
 * compaction, both fixed here.
 *
 * **Double shifting.** The original adds a class offset twice for any item
 * whose root has already been shifted. The fix is to align the whole block
 * inside `placeBlock` — so the recursion settles coordinates relative to a
 * classLeader, and offsets are added exactly once, at the end.
 *
 * **Shift accumulation**, which the erratum calls _"a serious flaw that has not
 * been documented before"_. The original computes a class's shift assuming the
 * class it is measured against is not itself shifted, so offsets are not
 * accumulated along critical paths in the DAG of classes. The fix is a second
 * pass over the classes in layer order, which their Lemma 1 shows is enough:
 * classes stack diagonally, so accumulating in this order needs no recursion.
 *
 * ## What is deliberately not here
 *
 * **Rüegg et al.'s inner shift** (GD 2015), which offsets a node within its
 * block so an edge between two differently-sized nodes with FIXED ports is
 * still straight. This board has no fixed ports at layout time: an anchor is
 * chosen by `resolveEdgeAttachments` from where the other node ended up, so there
 * is no offset to know here and nothing to correct for. Their other extension —
 * separation from each item's own extent rather than one global delta — is not
 * optional and is the `separation` argument below.
 */

/** The input, entirely in keys: the caller owns what an item actually is. */
export interface LayeredGraph {
  /** Items by column, in the order they sit within it. */
  columns: readonly (readonly string[])[];
  /** For each item, the items in the column BEFORE it that connect to it. */
  predecessors: ReadonlyMap<string, readonly string[]>;
  /** For each item, the items in the column AFTER it that connect to it. */
  successors: ReadonlyMap<string, readonly string[]>;
  /**
   * Whether this item is a dummy node rather than a node.
   *
   * A segment with a bend at BOTH ends is what the paper calls an inner
   * segment, and inner segments are the ones a conflict is resolved in favour
   * of — which is the whole mechanism by which long edges come out straight.
   */
  isDummyNode: (key: string) => boolean;
  /** The least space allowed between two items adjacent in a column. */
  separation: (first: string, second: string) => number;
}

const buildPositionsIn = (columns: readonly (readonly string[])[]): Map<string, number> =>
  new Map(columns.flatMap((column) => column.map((key, index): [string, number] => [key, index])));

const buildColumnIndexIn = (columns: readonly (readonly string[])[]): Map<string, number> =>
  new Map(columns.flatMap((column, index) => column.map((key): [string, number] => [key, index])));

const buildSegmentKey = (from: string, to: string): string => `${from} ${to}`;

/**
 * Segments that cross an inner one, which alignment must then refuse to follow.
 *
 * The paper's Algorithm 1. A long edge occupies a bend in every layer it
 * crosses, so its segments are the ones worth keeping straight; anything
 * crossing one is marked, and the alignment pass skips a marked segment rather
 * than bending the long edge around it.
 */
const findMarkedSegments = (
  graph: LayeredGraph,
  positions: ReadonlyMap<string, number>,
): Set<string> => {
  const marked = new Set<string>();
  const getPredecessors = (key: string): readonly string[] => graph.predecessors.get(key) ?? [];

  /** The dummy node in the previous column this item continues, if it is an inner segment. */
  const getInnerUpperDummyNode = (key: string): string | undefined =>
    graph.isDummyNode(key)
      ? getPredecessors(key).find((other) => graph.isDummyNode(other))
      : undefined;

  graph.columns.forEach((column, index) => {
    const next = graph.columns[index + 1];
    if (!next || index === 0) return;

    next.reduce<{ k0: number; l: number }>(
      (state, item, l1) => {
        const upper = getInnerUpperDummyNode(item);
        const isLast = l1 === next.length - 1;
        if (!isLast && upper === undefined) return state;

        const k1 = upper === undefined ? column.length - 1 : (positions.get(upper) ?? 0);

        Array.from({ length: l1 - state.l + 1 }, (_, offset) => state.l + offset).forEach((l) => {
          const w = next[l];
          if (!w) return;
          getPredecessors(w).forEach((u) => {
            const k = positions.get(u) ?? 0;
            if (k < state.k0 || k > k1) marked.add(buildSegmentKey(u, w));
          });
        });

        return { k0: k1, l: l1 + 1 };
      },
      { k0: 0, l: 0 },
    );
  });

  return marked;
};

interface Blocks {
  root: Map<string, string>;
  align: Map<string, string>;
}

/**
 * Each item aligned with a neighbour in the layer before it, forming blocks.
 *
 * The paper's Algorithm 2. An item takes its MEDIAN predecessor, which is the
 * choice that keeps a fan symmetric; where there are two medians it tries both.
 * The running `lastMatched` is what enforces planarity within the pass — an
 * alignment may not cross one already made in this layer — and a marked segment
 * is skipped outright.
 */
const alignBlocks = (
  graph: LayeredGraph,
  positions: ReadonlyMap<string, number>,
  marked: ReadonlySet<string>,
): Blocks => {
  const keys = graph.columns.flat();
  const root = new Map(keys.map((key) => [key, key]));
  const align = new Map(keys.map((key) => [key, key]));

  graph.columns.forEach((column, index) => {
    if (index === 0) return;

    column.reduce((lastMatched, item) => {
      const neighbours = [...(graph.predecessors.get(item) ?? [])].sort(
        (left, right) => (positions.get(left) ?? 0) - (positions.get(right) ?? 0),
      );
      if (neighbours.length === 0) return lastMatched;

      const middle = (neighbours.length - 1) / 2;
      const medians = [neighbours[Math.floor(middle)], neighbours[Math.ceil(middle)]];

      return medians.reduce((matched, candidate) => {
        if (!candidate || align.get(item) !== item) return matched;
        if (marked.has(buildSegmentKey(candidate, item))) return matched;

        const at = positions.get(candidate) ?? 0;
        if (matched >= at) return matched;

        align.set(candidate, item);
        root.set(item, root.get(candidate) ?? candidate);
        align.set(item, root.get(item) ?? item);
        return at;
      }, lastMatched);
    }, -1);
  });

  return { root, align };
};

/**
 * Blocks packed as tightly as their separations allow.
 *
 * The erratum's Algorithms 3a and 3b. `placeBlock` settles a block's coordinate
 * relative to its class's classLeader and then writes it to every member — which is
 * the first fix, and is what the subroutine's name always implied. The class
 * offsets are then accumulated in a separate pass, in layer order, which is the
 * second.
 */
const compact = (
  graph: LayeredGraph,
  positions: ReadonlyMap<string, number>,
  { root, align }: Blocks,
): Map<string, number> => {
  const keys = graph.columns.flat();
  const columnByKey = buildColumnIndexIn(graph.columns);
  const classLeader = new Map(keys.map((key) => [key, key]));
  const shift = new Map(keys.map((key) => [key, Number.POSITIVE_INFINITY]));
  const x = new Map<string, number>();

  /** The item immediately before this one in its own column. */
  const getPreviousInColumn = (key: string): string | undefined => {
    const column = graph.columns[columnByKey.get(key) ?? 0];
    const at = positions.get(key) ?? 0;
    return at > 0 ? column?.[at - 1] : undefined;
  };

  const placeBlock = (v: string): void => {
    if (x.has(v)) return;
    x.set(v, 0);

    const walk = (w: string): void => {
      const u = getPreviousInColumn(w);
      if (u) {
        const uRoot = root.get(u) ?? u;
        placeBlock(uRoot);
        if (classLeader.get(v) === v) classLeader.set(v, classLeader.get(uRoot) ?? uRoot);
        if (classLeader.get(v) === classLeader.get(uRoot)) {
          x.set(v, Math.max(x.get(v) ?? 0, (x.get(uRoot) ?? 0) + graph.separation(u, w)));
        }
      }

      const next = align.get(w) ?? w;
      if (next !== v) walk(next);
    };
    walk(v);

    // The whole block, not just its root — the erratum's first correction.
    const spread = (w: string): void => {
      const next = align.get(w) ?? w;
      if (next === v) return;
      x.set(next, x.get(v) ?? 0);
      classLeader.set(next, classLeader.get(v) ?? v);
      spread(next);
    };
    spread(v);
  };

  keys.forEach((key) => {
    if (root.get(key) === key) placeBlock(key);
  });

  /*
   * Class offsets, accumulated in layer order — the erratum's second correction.
   *
   * Lemma 1: for two items in one layer, the one further along cannot reach a
   * HIGHER classLeader than the one before it. So classes stack diagonally, and walking
   * the layers in order visits each class after the ones it is measured against.
   */
  graph.columns.forEach((column) => {
    const first = column[0];
    if (!first || classLeader.get(first) !== first) return;
    if (shift.get(first) === Number.POSITIVE_INFINITY) shift.set(first, 0);

    const walkClass = (from: string): void => {
      const placeDownBlock = (v: string): string => {
        const u = getPreviousInColumn(v);
        if (u) {
          const previousLeader = classLeader.get(u) ?? u;
          const known = shift.get(previousLeader) ?? Number.POSITIVE_INFINITY;
          const candidate =
            (shift.get(classLeader.get(v) ?? v) ?? 0) +
            (x.get(v) ?? 0) -
            ((x.get(u) ?? 0) + graph.separation(u, v));
          shift.set(previousLeader, Math.min(known, candidate));
        }

        const next = align.get(v) ?? v;
        return next === (root.get(v) ?? v) ? v : placeDownBlock(next);
      };

      const last = placeDownBlock(from);
      const inColumn = graph.columns[columnByKey.get(last) ?? 0];
      const nextKey = inColumn?.[(positions.get(last) ?? 0) + 1];
      if (nextKey && classLeader.get(nextKey) === classLeader.get(last)) walkClass(nextKey);
    };
    walkClass(first);
  });

  return new Map(
    keys.map((key) => {
      const offset = shift.get(classLeader.get(key) ?? key) ?? 0;
      return [key, (x.get(key) ?? 0) + (Number.isFinite(offset) ? offset : 0)];
    }),
  );
};

/** One of the four passes: layers reversed, or each layer's order reversed. */
const withReversedColumns = (
  graph: LayeredGraph,
  upward: boolean,
  rightward: boolean,
): LayeredGraph => {
  const columns = graph.columns.map((column) => (rightward ? [...column].reverse() : column));

  return {
    columns: upward ? [...columns].reverse() : columns,
    // Reversing the layer sequence swaps which side is "before".
    predecessors: upward ? graph.successors : graph.predecessors,
    successors: upward ? graph.predecessors : graph.successors,
    isDummyNode: graph.isDummyNode,
    separation: graph.separation,
  };
};

/**
 * The balanced coordinate for every item, in the units `separation` speaks.
 *
 * Four extremal layouts — the layers walked in both directions, each layer read
 * in both directions — averaged over the two middle values. That is the paper's
 * own recipe and the reason its drawings look symmetric: a single pass is
 * compacted hard toward one end, and which end is an accident of how the input
 * happened to be ordered.
 */
export const buildBalancedCoordinates = (graph: LayeredGraph): Map<string, number> => {
  const keys = graph.columns.flat();
  if (keys.length === 0) return new Map();

  const passes = [
    { upward: false, rightward: false },
    { upward: false, rightward: true },
    { upward: true, rightward: false },
    { upward: true, rightward: true },
  ].map(({ upward, rightward }) => {
    const view = withReversedColumns(graph, upward, rightward);
    const positions = buildPositionsIn(view.columns);
    const marked = findMarkedSegments(view, positions);
    const placed = compact(view, positions, alignBlocks(view, positions, marked));

    // A rightward pass is measured from the other end, so it comes back mirrored.
    const values = rightward ? new Map([...placed].map(([key, at]) => [key, -at])) : placed;

    // Each pass is compacted against its own zero; align them all on their least
    // value, or the average would be of four unrelated origins.
    const least = Math.min(...values.values());
    return new Map([...values].map(([key, at]) => [key, at - least]));
  });

  return new Map(
    keys.map((key) => {
      const four = passes.map((pass) => pass.get(key) ?? 0).sort((left, right) => left - right);
      return [key, ((four[1] ?? 0) + (four[2] ?? 0)) / 2];
    }),
  );
};
