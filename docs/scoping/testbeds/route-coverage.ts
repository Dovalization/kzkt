// How much of what a node DRAWS does the router run its lines through?
//
// The router's obstacle set is the card face (`nodeBounds`, 192 x 120). What a
// reader sees is `nodeHitBounds` — the face plus the label above it and the
// badge row below, 192 x 175. This measures the gap between those two claims,
// in world units of drawn line, over the whole design and at several values of
// `ROW_SPACING`.
//
//   pnpm exec tsx docs/scoping/testbeds/route-coverage.ts          # the table
//   pnpm exec tsx docs/scoping/testbeds/route-coverage.ts 192 svg  # one drawing
//
// `ROW_SPACING` is varied WITHOUT editing the constant: every `y` that
// `layeredLayout` emits is a multiple of ROW_SPACING / 2 — the column centring
// is the only half-step — so scaling `y` uniformly is exactly the layout that
// constant would have produced. See `docs/scoping/scope-layered-layout.md`.
import { layeredLayout } from "kzkt/design/auto-layout";
import { loadComponentRegistry } from "kzkt/registry/loader";

import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgePath } from "@/board/edge-geometry";
import { nodeHitBounds } from "@/board/node-frame";
import { nodeBounds } from "@/board/node-geometry";

import type { Point, WorldRect } from "@/board/projection";
import type { Design, Edge } from "kzkt/design/design";

/** The photo-upload pipeline, as built on the board on 2026-09-04. */
const NODES: [string, string][] = [
  ["client", "traffic.client"],
  ["lb", "net.load_balancer"],
  ["gw", "net.api_gateway"],
  ["app", "compute.app_server"],
  ["object", "storage.object"],
  ["sql", "storage.sql"],
  ["queue", "queue.broker"],
  ["worker", "compute.worker"],
  ["cdn", "cache.cdn"],
];

const wire = (id: string, from: string, to: string, mode: "sync" | "async" = "sync"): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode,
  fanout: 1,
});

const BASE: Design = {
  schema: "sdc/design@1",
  title: "Photo upload pipeline",
  nodes: NODES.map(([id, component]) => ({ id, component, replicas: 1 })),
  edges: [
    wire("client-lb", "client", "lb"),
    wire("lb-gw", "lb", "gw"),
    wire("gw-app", "gw", "app"),
    wire("app-object", "app", "object"),
    wire("app-sql", "app", "sql"),
    wire("app-queue", "app", "queue", "async"),
    wire("queue-worker", "queue", "worker"),
    wire("worker-object", "worker", "object"),
    wire("client-cdn", "client", "cdn"),
    wire("cdn-object", "cdn", "object"),
  ],
};

const components = loadComponentRegistry();

const atRowSpacing = (rowSpacing: number): Design => {
  const laid = layeredLayout(BASE);
  const scale = rowSpacing / 168;

  return {
    ...BASE,
    layout: Object.fromEntries(
      Object.entries(laid).map(([id, hint]) => [id, { x: hint.x, y: hint.y * scale }]),
    ),
  };
};

/** `edge-anchors.ts`'s own overlap measure, copied so this reads one number. */
const overlapAlong = (from: Point, to: Point, box: WorldRect): number => {
  const isHorizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const along = isHorizontal ? [from.x, to.x] : [from.y, to.y];
  const across = isHorizontal ? from.y : from.x;
  const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
  const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];

  if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return 0;

  const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
  const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);

  return Math.max(0, high - low);
};

const routed = (design: Design) => {
  const positions = new Map<string, Point>(
    Object.entries(design.layout ?? {}).map(([id, hint]) => [id, { x: hint.x, y: hint.y }]),
  );
  const lookup = (nodeId: string) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
  const anchors = resolveEdgeAnchors(design, lookup);

  const paths = design.edges.flatMap((edge) => {
    const attachment = anchors.get(edge.id);
    if (!attachment) return [];
    return [
      {
        edge,
        path: edgePath(attachment.from, attachment.to, {
          fromSide: attachment.fromSide,
          toSide: attachment.toSide,
          ...(attachment.via ? { via: attachment.via } : {}),
        }),
      },
    ];
  });

  return { positions, paths };
};

const coverage = (design: Design) => {
  const { positions, paths } = routed(design);
  const cards = [...positions.values()].map((at) => nodeBounds(at));
  const fulls = [...positions.values()].map((at) => nodeHitBounds(at));

  let throughCard = 0;
  let throughFull = 0;
  const cutting: string[] = [];

  paths.forEach(({ edge, path }) => {
    let mine = 0;
    path.forEach((point, index) => {
      const previous = path[index - 1];
      if (!previous) return;
      cards.forEach((box) => {
        const value = overlapAlong(previous, point, box);
        throughCard += value;
        mine += value;
      });
      fulls.forEach((box) => {
        throughFull += overlapAlong(previous, point, box);
      });
    });
    if (mine > 0) cutting.push(`${edge.id}=${String(Math.round(mine))}`);
  });

  return { throughCard, band: throughFull - throughCard, cutting };
};

/** The same drawing the board would produce, as SVG, for reading by eye. */
const svg = (design: Design): string => {
  const { positions, paths } = routed(design);
  const flip = (point: Point) => ({ x: point.x, y: -point.y });
  const boxes = [...positions.values()].map((at) => ({
    card: nodeBounds(at),
    full: nodeHitBounds(at),
  }));

  const corners = boxes.flatMap(({ full }) => [
    { x: full.minX, y: -full.maxY },
    { x: full.maxX, y: -full.minY },
  ]);
  const pad = 40;
  const minX = Math.min(...corners.map((p) => p.x)) - pad;
  const maxX = Math.max(...corners.map((p) => p.x)) + pad;
  const minY = Math.min(...corners.map((p) => p.y)) - pad;
  const maxY = Math.max(...corners.map((p) => p.y)) + pad;

  const rect = (box: WorldRect, cls: string) =>
    `<rect x="${String(box.minX)}" y="${String(-box.maxY)}" width="${String(box.maxX - box.minX)}" height="${String(box.maxY - box.minY)}" class="${cls}"/>`;

  const bands = boxes
    .map(({ card, full }) =>
      [rect({ ...full, minY: card.maxY }, "band"), rect({ ...full, maxY: card.minY }, "band")].join(
        "",
      ),
    )
    .join("");
  const cards = boxes.map(({ card }) => rect(card, "card")).join("");
  const lines = paths
    .map(({ edge, path }) => {
      const points = path
        .map(flip)
        .map((p) => `${String(p.x)},${String(p.y)}`)
        .join(" ");
      return `<polyline points="${points}" data-edge="${edge.id}" class="${edge.mode === "async" ? "async" : "edge"}"/>`;
    })
    .join("");

  return [
    `<svg viewBox="${String(minX)} ${String(minY)} ${String(maxX - minX)} ${String(maxY - minY)}" xmlns="http://www.w3.org/2000/svg">`,
    `<style>.band{fill:rgba(227,165,63,.13)}.card{fill:#16222e;stroke:#35566b;stroke-width:2}`,
    `.edge{fill:none;stroke:#4fb9e8;stroke-width:4}.async{fill:none;stroke:#55707f;stroke-width:4;stroke-dasharray:14 10}`,
    `[data-edge="app-object"]{stroke:#e35f50}</style>`,
    bands,
    lines,
    cards,
    "</svg>",
  ].join("");
};

const [spacing, format] = process.argv.slice(2);

if (format === "svg") {
  process.stdout.write(svg(atRowSpacing(Number(spacing ?? 168))));
} else {
  const CARD_HEIGHT = 120;
  const FOOTPRINT_HEIGHT = 175;

  console.log(
    `card face 192 x ${String(CARD_HEIGHT)}, drawn footprint 192 x ${String(FOOTPRINT_HEIGHT)}\n`,
  );
  console.log("ROW   channel   band crossed   card cut   cutting");
  [168, 192, 216, 240, 264].forEach((rowSpacing) => {
    const { throughCard, band, cutting } = coverage(atRowSpacing(rowSpacing));
    console.log(
      [
        String(rowSpacing).padEnd(5),
        String(rowSpacing - FOOTPRINT_HEIGHT).padStart(7),
        String(Math.round(band)).padStart(14),
        String(Math.round(throughCard)).padStart(11),
        `   ${cutting.join(", ")}`,
      ].join(""),
    );
  });
}
