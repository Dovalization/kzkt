import type { Design, Edge, LayoutHint } from "./design";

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
 * **Depth from the sources, not from the document order.** A node's column is
 * the longest path to it from a node nothing calls, which is what makes a
 * request flow left to right and puts the datastores at the right-hand edge
 * where a reader expects them.
 *
 * **Two bands, and the split is what the caller waits on.** Everything the
 * request path reaches synchronously sits on one spine; everything reachable
 * only by crossing an unawaited async edge drops to a band below it. That is a
 * real distinction rather than a decoration — the top row is the latency
 * budget, the bottom row is work that happens after the answer went out — and
 * it is the same reading `Edge.awaited` already gives the solver.
 */

/** One column per hop, one row per sibling — the same steps the starters use. */
const COLUMN_SPACING = 288;
const ROW_SPACING = 168;

/** The spine, and the band under it. */
const SPINE = 0;
const AFTER_THE_ANSWER = 1;

/**
 * Whether the caller waits on this edge, which is what keeps its target on the
 * spine.
 *
 * `awaited` is the whole reason this is not `mode === "sync"`: an async call
 * the caller genuinely blocks on is on the critical path, and Phase 7 made the
 * solver treat it that way. A layout that disagreed would put the node driving
 * a latency budget in the band labelled "not the latency budget".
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
 * A node's place in its column, as a signed offset from the column's middle.
 *
 * A ROW index, not a coordinate: bigger is further down the column, which is
 * the direction a reader counts in. `layeredLayout` negates it on the way out,
 * because the board's axis runs the maths way — `projection.ts` maps world `y`
 * to `centerY - …`, so up the screen is the LARGER `y`. Writing this in screen
 * terms and negating once is what keeps the barycentre sweep readable; doing it
 * the other way round put the first sibling at the bottom of every column.
 */
const centred = (row: number, size: number): number => row - (size - 1) / 2;

/**
 * The columns, each ordered so its nodes sit near the ones they connect to.
 *
 * The barycentre sweep every layered drawing uses: a node's place in its column
 * is the mean place of its neighbours in the column beside it, which is what
 * stops a fan-out crossing itself. Forwards on the callers, back on the
 * targets, forwards once more — three sweeps rather than a convergence test,
 * because the result goes into a document and has to be the same every time.
 *
 * Document order breaks every tie, so a design with no edges at all comes out
 * in the order it was written.
 */
const orderedColumns = (
  design: Design,
  callers: ReadonlyMap<string, Edge[]>,
  depths: ReadonlyMap<string, number>,
  bands: ReadonlyMap<string, number>,
): Map<string, string[]> => {
  const key = (nodeId: string) =>
    `${String(bands.get(nodeId) ?? SPINE)}:${String(depths.get(nodeId) ?? 0)}`;
  const documentOrder = new Map(design.nodes.map((node, index) => [node.id, index]));

  const columns = design.nodes.reduce<Map<string, string[]>>(
    (byKey, node) => byKey.set(key(node.id), [...(byKey.get(key(node.id)) ?? []), node.id]),
    new Map(),
  );

  const targets = design.edges.reduce<Map<string, string[]>>(
    (byCaller, edge) =>
      byCaller.set(edge.from.node, [...(byCaller.get(edge.from.node) ?? []), edge.to.node]),
    new Map(),
  );
  const neighbours = (nodeId: string, towards: "callers" | "targets"): string[] =>
    towards === "callers"
      ? (callers.get(nodeId) ?? []).map((edge) => edge.from.node)
      : (targets.get(nodeId) ?? []);

  const place = new Map(
    [...columns.values()].flatMap((nodeIds) =>
      nodeIds.map((nodeId, row): [string, number] => [nodeId, centred(row, nodeIds.length)]),
    ),
  );

  const sweep = (towards: "callers" | "targets", deepestFirst: boolean): void => {
    const byDepth = [...columns.entries()].sort(
      ([, left], [, right]) =>
        ((depths.get(left[0] ?? "") ?? 0) - (depths.get(right[0] ?? "") ?? 0)) *
        (deepestFirst ? -1 : 1),
    );

    byDepth.forEach(([columnKey, nodeIds]) => {
      const barycentre = (nodeId: string): number => {
        const seen = neighbours(nodeId, towards).flatMap((other) => {
          const at = place.get(other);
          return at === undefined ? [] : [at];
        });
        return seen.length === 0
          ? (place.get(nodeId) ?? 0)
          : seen.reduce((total, at) => total + at, 0) / seen.length;
      };

      const ordered = [...nodeIds].sort(
        (left, right) =>
          barycentre(left) - barycentre(right) ||
          (documentOrder.get(left) ?? 0) - (documentOrder.get(right) ?? 0),
      );

      columns.set(columnKey, ordered);
      ordered.forEach((nodeId, row) => place.set(nodeId, centred(row, ordered.length)));
    });
  };

  sweep("callers", false);
  sweep("targets", true);
  sweep("callers", false);

  return columns;
};

/**
 * A position for every node, centred per column.
 *
 * Returned whole rather than merged into whatever the design already has: this
 * is for a design with NO layout, and a caller holding hints of its own should
 * keep them instead of asking for these.
 */
export const layeredLayout = (design: Design): Record<string, LayoutHint> => {
  const callers = callersByNode(design);
  const depths = depthByNode(design, callers);
  const bands = bandByNode(design, callers, depths);
  const columns = orderedColumns(design, callers, depths, bands);

  /*
   * Where the second band starts, in whole rows BELOW the spine.
   *
   * Clear of the tallest column on each side, so the two bands never interleave
   * however wide a fan either one carries — and a whole number of steps, so the
   * band offset does not put every node below it on a half-step. The importers
   * write this straight into `layout` with nothing to snap it.
   */
  const tallest = (band: number): number =>
    Math.max(
      0,
      ...[...columns.entries()]
        .filter(([columnKey]) => columnKey.startsWith(`${String(band)}:`))
        .map(([, nodeIds]) => nodeIds.length),
    );
  const gap =
    tallest(AFTER_THE_ANSWER) === 0
      ? 0
      : Math.ceil((tallest(SPINE) - 1) / 2 + (tallest(AFTER_THE_ANSWER) - 1) / 2 + 1) * ROW_SPACING;

  return Object.fromEntries(
    [...columns.values()].flatMap((nodeIds) =>
      nodeIds.map((nodeId, row) => [
        nodeId,
        {
          x: (depths.get(nodeId) ?? 0) * COLUMN_SPACING,
          // Centred on the column's own middle, so a wide fan sits either side
          // of the node that caused it rather than hanging below it.
          // Negated: the row index counts down the screen and world `y` counts
          // up it. See `centred`.
          y: -(
            centred(row, nodeIds.length) * ROW_SPACING +
            (bands.get(nodeId) === AFTER_THE_ANSWER ? gap : 0)
          ),
        },
      ]),
    ),
  );
};
