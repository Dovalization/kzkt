// Does a bend somebody placed survive the rest of the board?
//
// PLACEMENT E10: "a bend I placed is not affected by anything else on
// the board." `scope-edge-placement.md` §2.4 measured the failure once, by hand:
// an edge's stub grows when another edge sorts ahead of it on the same side, and
// `keptWaypoints` then drops every waypoint the longer stub has overtaken. This is
// that measurement made repeatable, so the three repairs in
// `scope-board-ux.md` §4 can be compared on the same boards.
//
//   pnpm exec tsx docs/evidence/testbeds/bend-survival.ts
//
// Per case: how many declared waypoints the router walks, how much line doubles
// back on itself (a reversal is what the trim exists to prevent), how many times
// two edges cross or run on top of each other, and how much card the lines cover.
// Nothing here asserts; the numbers go in the note.

import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, SCENARIOS } from "kzkt/registry/loader";

import { buildLayeredLayout } from "@/board/auto-layout";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { getExtentBounds } from "@/board/node-frame";
import { getCardBounds } from "@/board/node-geometry";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Point, WorldRect } from "@/board/projection";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";

const components = buildComponentRegistry();

const lookupIn = (design: Design): EndpointLookup => {
  const positions = resolvePositions(design);
  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.componentId) : undefined };
  };
};

type Segment = readonly [Point, Point];

const segmentsOf = (path: readonly Point[]): Segment[] =>
  path.slice(1).map((to, index) => [path[index] as Point, to] as const);

const isHorizontal = ([from, to]: Segment): boolean => from.y === to.y;

/** Line that doubles back on the segment before it, in world units. */
const reversalIn = (path: readonly Point[]): number =>
  segmentsOf(path).reduce((total, segment, index, segments) => {
    const previous = segments[index - 1];
    if (!previous || isHorizontal(previous) !== isHorizontal(segment)) return total;
    const axis = isHorizontal(segment) ? "x" : "y";
    const before = previous[1][axis] - previous[0][axis];
    const after = segment[1][axis] - segment[0][axis];
    return Math.sign(before) * Math.sign(after) < 0
      ? total + Math.min(Math.abs(before), Math.abs(after))
      : total;
  }, 0);

const between = (value: number, low: number, high: number): boolean =>
  value > Math.min(low, high) && value < Math.max(low, high);

/** A horizontal and a vertical segment meeting in both their interiors. */
const crosses = (one: Segment, other: Segment): boolean => {
  if (isHorizontal(one) === isHorizontal(other)) return false;
  const [horizontal, vertical] = isHorizontal(one) ? [one, other] : [other, one];
  return (
    between(vertical[0].x, horizontal[0].x, horizontal[1].x) &&
    between(horizontal[0].y, vertical[0].y, vertical[1].y)
  );
};

/** Two collinear segments sharing more than a point, in world units. */
const overlapOf = (one: Segment, other: Segment): number => {
  if (isHorizontal(one) !== isHorizontal(other)) return 0;
  const axis = isHorizontal(one) ? "x" : "y";
  const across = isHorizontal(one) ? "y" : "x";
  if (one[0][across] !== other[0][across]) return 0;
  const low = Math.max(
    Math.min(one[0][axis], one[1][axis]),
    Math.min(other[0][axis], other[1][axis]),
  );
  const high = Math.min(
    Math.max(one[0][axis], one[1][axis]),
    Math.max(other[0][axis], other[1][axis]),
  );
  return Math.max(0, high - low);
};

const overlapAlong = (from: Point, to: Point, box: WorldRect): number => {
  const horizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const along = horizontal ? [from.x, to.x] : [from.y, to.y];
  const across = horizontal ? from.y : from.x;
  const acrossSpan = horizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
  const alongSpan = horizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];
  if (across <= (acrossSpan[0] ?? 0) || across >= (acrossSpan[1] ?? 0)) return 0;
  const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
  const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);
  return Math.max(0, high - low);
};

interface Report {
  declared: number;
  walked: number;
  reversal: number;
  crossings: number;
  overlap: number;
  cardCut: number;
  extentCut: number;
}

const measure = (design: Design): Report => {
  const positions = resolvePositions(design);
  const attachments = resolveEdgeAttachments(design, lookupIn(design));
  const paths = new Map(
    design.edges.flatMap((edge) => {
      const attachment = attachments.get(edge.id);
      return attachment
        ? [[edge.id, buildEdgePath(attachment.from, attachment.to, attachment)] as const]
        : [];
    }),
  );

  // A declared point counts as walked only if the drawn line passes through it:
  // a trimmed one is absent and a clamped one is somewhere else, and E10 is
  // about where the bend was left, not whether something was drawn near it.
  const counted = design.edges.reduce(
    (total, edge) => {
      const declared = design.routes?.[edge.id]?.waypoints ?? [];
      const path = paths.get(edge.id) ?? [];
      const walked = declared.filter((point) =>
        path.some((drawn) => drawn.x === point.x && drawn.y === point.y),
      ).length;
      return { declared: total.declared + declared.length, walked: total.walked + walked };
    },
    { declared: 0, walked: 0 },
  );

  const reversal = [...paths.values()].reduce((total, path) => total + reversalIn(path), 0);

  const ids = [...paths.keys()];
  const pairwise = ids.reduce(
    (total, one, index) =>
      ids.slice(index + 1).reduce((running, other) => {
        const left = segmentsOf(paths.get(one) ?? []);
        const right = segmentsOf(paths.get(other) ?? []);
        return left.reduce(
          (sum, a) =>
            right.reduce(
              (inner, b) => ({
                crossings: inner.crossings + (crosses(a, b) ? 1 : 0),
                overlap: inner.overlap + overlapOf(a, b),
              }),
              sum,
            ),
          running,
        );
      }, total),
    { crossings: 0, overlap: 0 },
  );

  const cut = (bounds: (at: Point) => WorldRect): number =>
    design.edges.reduce((total, edge) => {
      const path = paths.get(edge.id) ?? [];
      return [...positions.entries()].reduce((running, [id, at]) => {
        if (id === edge.from.nodeId || id === edge.to.nodeId) return running;
        return (
          running +
          segmentsOf(path).reduce((sum, [a, b]) => sum + overlapAlong(a, b, bounds(at)), 0)
        );
      }, total);
    }, 0);

  return {
    ...counted,
    reversal,
    ...pairwise,
    cardCut: cut(getCardBounds),
    extentCut: cut(getExtentBounds),
  };
};

const row = (label: string, report: Report): void => {
  console.log(
    [
      label.padEnd(36),
      `${String(report.walked)}/${String(report.declared)}`.padStart(7),
      String(Math.round(report.reversal)).padStart(9),
      String(report.crossings).padStart(6),
      String(Math.round(report.overlap)).padStart(8),
      String(Math.round(report.cardCut)).padStart(6),
      String(Math.round(report.extentCut)).padStart(7),
    ].join(" "),
  );
};

const header = (): void => {
  console.log(
    [
      "case".padEnd(36),
      "walked".padStart(7),
      "reversal".padStart(9),
      "cross".padStart(6),
      "overlap".padStart(8),
      "card".padStart(6),
      "extent".padStart(7),
    ].join(" "),
  );
};

// ── 1. The audit's case: a bend 36 out, then a neighbour joins the side ────

const node = (id: string, component: string): NodeInstance => ({
  id,
  componentId: component,
  replicas: 1,
});
const wire = (id: string, from: string, to: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
});

const bent: Design = {
  title: "a bend, alone",
  nodes: [node("api", "app-server"), node("db", "sql-store")],
  edges: [wire("api-db", "api", "db")],
  layout: { api: { x: 0, y: 0 }, db: { x: 720, y: 240 } },
  // The Z's vertical run slid to 36 off the card's right edge (96 + 36).
  routes: {
    "api-db": {
      waypoints: [
        { x: 132, y: 0 },
        { x: 132, y: 240 },
      ],
    },
  },
};

const withNeighbours = (count: number): Design => ({
  ...bent,
  nodes: [
    ...bent.nodes,
    ...Array.from({ length: count }, (_, i) => node(`db${String(i + 2)}`, "sql-store")),
  ],
  edges: [
    ...bent.edges,
    ...Array.from({ length: count }, (_, i) =>
      wire(`api-db${String(i + 2)}`, "api", `db${String(i + 2)}`),
    ),
  ],
  layout: {
    ...bent.layout,
    ...Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `db${String(i + 2)}`,
        { x: 720, y: -240 * (i + 1) },
      ]),
    ),
  },
});

console.log("1. A bend 36 units off the card's edge, as neighbours join the side\n");
header();
row("alone on the side", measure(bent));
row("one more edge on the side", measure(withNeighbours(1)));
row("two more edges on the side", measure(withNeighbours(2)));

// ── 2. The corpus's own route, and the same neighbours joining ─────────────

const checkout = buildScenarioStarterDesign(SCENARIOS.get("checkout.fan-out") as never);
const below = (count: number): Design => ({
  ...checkout,
  nodes: [
    ...checkout.nodes,
    ...Array.from({ length: count }, (_, i) => node(`audit${String(i + 1)}`, "sql-store")),
  ],
  edges: [
    ...checkout.edges,
    ...Array.from({ length: count }, (_, i) =>
      wire(`orders-audit${String(i + 1)}`, "orders", `audit${String(i + 1)}`),
    ),
  ],
  layout: {
    ...checkout.layout,
    ...Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`audit${String(i + 1)}`, { x: -288 * i, y: -480 }]),
    ),
  },
});

console.log("\n2. checkout.fan-out's authored route, as edges join the API's bottom side\n");
header();
row("as shipped", measure(checkout));
row("one more edge below", measure(below(1)));
row("two more edges below", measure(below(2)));

// ── 3. Every starter after layeredLayout, whose long edges carry via ───────

console.log("\n3. Every starter after layeredLayout — the corridors the layout wrote\n");
header();
[...SCENARIOS.values()].forEach((scenario) => {
  if (!scenario.starter) return;
  const seed = buildScenarioStarterDesign(scenario);
  const laid: Design = { ...seed, ...buildLayeredLayout(seed) };
  row(scenario.id, measure(laid));
});
