// What moves that the reader did not touch?
//
// `route-fragility.ts` asks whether a route is GOOD — how much card it cuts.
// This one asks whether it is STABLE: after an edit, how much of the board that
// the edit was not about has been redrawn. Four measurements, each isolating one
// mechanism in `edge-attachments.ts`.
//
//   pnpm exec tsx docs/evidence/testbeds/route-stability.ts
//
//   1. EDGE ORDER    the same design, its `edges` array rotated
//   2. BLAST RADIUS  one node nudged one grid step; edges NOT attached to it
//   3. SIDE FLIPS    one node swept past the facing thresholds
//   4. SHARED SIDES  how much of the corpus can feel 1 and 2 at all
//   5. ONE MORE EDGE  a new edge drawn between two cards already on the board
//
// The corpus is five sparse starters, so it is the floor rather than the case.
// Part 6 repeats 2 and 5 on `tests/bench/designs.ts`'s tree, which is the shape
// a real estate has and dense enough for a side to carry more than one edge.
import { SCENARIOS } from "kzkt/registry/loader";

import { tree } from "../../../tests/bench/designs";

import { buildLayeredLayout } from "@/board/auto-layout";
import {
  buildSideClaims,
  findKeptWaypoints,
  resolveEdgeAttachments,
} from "@/board/edge-attachments";
import { buildEdgePath, buildOffsetPoint } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
import { components } from "@/components/canvas/registry";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Design } from "kzkt/design/design";

const lookupIn = (design: Design): EndpointLookup => {
  const positions = resolvePositions(design);
  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
};

/** Every edge's drawn polyline, as a comparable string, keyed by edge id. */
const drawn = (design: Design): Map<string, string> => {
  const attachments = resolveEdgeAttachments(design, lookupIn(design));

  return design.edges.reduce<Map<string, string>>((paths, edge) => {
    const attachment = attachments.get(edge.id);
    if (!attachment) return paths;

    const path = buildEdgePath(attachment.from, attachment.to, attachment)
      .map(({ x, y }) => `${String(Math.round(x))},${String(Math.round(y))}`)
      .join(" ");

    return paths.set(edge.id, `${attachment.fromSide}|${attachment.toSide}|${path}`);
  }, new Map());
};

/** Which SIDE each end took, ignoring the corridor between them. */
const sides = (design: Design): Map<string, string> => {
  const attachments = resolveEdgeAttachments(design, lookupIn(design));

  return design.edges.reduce<Map<string, string>>((taken, edge) => {
    const attachment = attachments.get(edge.id);
    return attachment ? taken.set(edge.id, `${attachment.fromSide}|${attachment.toSide}`) : taken;
  }, new Map());
};

/** How much card every edge on a board covers, in world units. */
const cardCut = (design: Design): number => {
  const positions = resolvePositions(design);
  const attachments = resolveEdgeAttachments(design, lookupIn(design));
  const cards = [...positions.values()].map((at) => getCardBounds(at));

  return design.edges.reduce((total, edge) => {
    const attachment = attachments.get(edge.id);
    if (!attachment) return total;

    const path = buildEdgePath(attachment.from, attachment.to, attachment);
    return path.reduce((running, point, index) => {
      const previous = path[index - 1];
      if (!previous) return running;

      const isHorizontal = Math.abs(point.x - previous.x) >= Math.abs(point.y - previous.y);
      return (
        running +
        cards.reduce((covered, box) => {
          const across = isHorizontal ? previous.y : previous.x;
          const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
          if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return covered;

          const along = isHorizontal ? [previous.x, point.x] : [previous.y, point.y];
          const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];
          const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
          const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);
          return covered + Math.max(0, high - low);
        }, 0)
      );
    }, total);
  }, 0);
};

const differing = (before: Map<string, string>, after: Map<string, string>): string[] =>
  [...before].flatMap(([id, was]) => (after.get(id) === was ? [] : [id]));

const starters = (): { id: string; authored: Design; laid: Design }[] =>
  [...SCENARIOS.values()].flatMap((scenario) => {
    const starter = scenario.starter;
    if (!starter) return [];

    const authored: Design = {
      schema: "sdc/design@1",
      title: scenario.id,
      nodes: starter.nodes,
      edges: starter.edges,
      ...(starter.layout ? { layout: starter.layout } : {}),
      ...(starter.routes ? { routes: starter.routes } : {}),
    };

    return [{ id: scenario.id, authored, laid: { ...authored, ...buildLayeredLayout(authored) } }];
  });

const GRID = 24;

/** Resolved positions as a `layout` the schema accepts. */
const layoutFrom = (positions: ReadonlyMap<string, { x: number; y: number }>) =>
  Object.fromEntries([...positions].map(([id, at]) => [id, { x: at.x, y: at.y }]));

const boards = starters();

// ── 1. The same design, with its edges in a different order ────────────
//
// `Lanes` says it in as many words: "the first edge to claim a corridor keeps
// it", so the walk order decides. The document's own order is what the walk
// uses, and nothing about a design's MEANING depends on it — `canonicalDesignForm`
// sorts before anything compares. Every rotation below is the same design.
console.log("1. EDGE ORDER — the same design, `edges` rotated\n");
console.log("starter                edges | rotations | edges redrawn (worst)  sides changed");

boards.forEach(({ id, laid }) => {
  const base = drawn(laid);
  const baseSides = sides(laid);

  const rotations = laid.edges.map((_, at) => ({
    ...laid,
    edges: [...laid.edges.slice(at), ...laid.edges.slice(0, at)],
  }));

  const moved = rotations.map((design) => differing(base, drawn(design)).length);
  const flipped = rotations.map((design) => differing(baseSides, sides(design)).length);

  console.log(
    [
      id.padEnd(22),
      String(laid.edges.length).padStart(5),
      " |",
      String(rotations.length).padStart(10),
      " |",
      String(Math.max(...moved)).padStart(11),
      "            ",
      String(Math.max(...flipped)).padStart(4),
    ].join(""),
  );
});

// ── 2. One node nudged, and what else moved ────────────────────────────
//
// An edge attached to the node that moved SHOULD be redrawn. This counts the
// others: the ones whose two cards are exactly where they were.
console.log("\n2. BLAST RADIUS — one node nudged one grid step\n");
console.log("starter                nudges | untouched edges redrawn:  worst   mean");

boards.forEach(({ id, laid }) => {
  const positions = resolvePositions(laid);
  const base = drawn(laid);

  const spread = laid.nodes.flatMap((node) =>
    [
      { x: GRID, y: 0 },
      { x: -GRID, y: 0 },
      { x: 0, y: GRID },
      { x: 0, y: -GRID },
    ].flatMap((delta) => {
      const at = positions.get(node.id);
      if (!at) return [];

      const nudged: Design = {
        ...laid,
        layout: {
          ...layoutFrom(positions),
          [node.id]: { x: at.x + delta.x, y: at.y + delta.y },
        },
      };

      // Only the edges neither of whose ends moved.
      const elsewhere = new Set(
        laid.edges
          .filter((edge) => edge.from.node !== node.id && edge.to.node !== node.id)
          .map((edge) => edge.id),
      );

      return [differing(base, drawn(nudged)).filter((edgeId) => elsewhere.has(edgeId)).length];
    }),
  );

  const mean = spread.reduce((total, each) => total + each, 0) / Math.max(1, spread.length);

  console.log(
    [
      id.padEnd(22),
      String(spread.length).padStart(6),
      " |",
      String(Math.max(...spread)).padStart(25),
      String(mean.toFixed(1)).padStart(7),
    ].join(""),
  );
});

// ── 3. A node swept past the facing thresholds ─────────────────────────
//
// `facing` is a step function of the two centres: `isStacked` at one card width,
// `isSideBySide` at one drawn height. A sweep crosses both. Each flip is an edge
// jumping from one face of a card to another between two frames of a drag.
console.log("\n3. SIDE FLIPS — one node swept 20 grid steps across the board\n");
console.log("starter                sweeps | side flips per sweep:  worst   total");

boards.forEach(({ id, laid }) => {
  const positions = resolvePositions(laid);

  const perSweep = laid.nodes.flatMap((node) =>
    (
      [
        { x: GRID, y: 0 },
        { x: 0, y: GRID },
      ] as const
    ).flatMap((stride) => {
      const at = positions.get(node.id);
      if (!at) return [];

      const walked = Array.from({ length: 21 }, (_, step) => ({
        ...laid,
        layout: {
          ...layoutFrom(positions),
          [node.id]: {
            x: at.x + stride.x * (step - 10),
            y: at.y + stride.y * (step - 10),
          },
        },
      })).map(sides);

      return [
        walked.reduce(
          (flips, taken, index) =>
            index === 0 ? flips : flips + differing(walked[index - 1] ?? taken, taken).length,
          0,
        ),
      ];
    }),
  );

  console.log(
    [
      id.padEnd(22),
      String(perSweep.length).padStart(6),
      " |",
      String(Math.max(...perSweep)).padStart(23),
      String(perSweep.reduce((total, each) => total + each, 0)).padStart(8),
    ].join(""),
  );
});

// ── 4. How much of the corpus can feel any of it ───────────────────────
//
// Slot order, the nested stub and the compressing pitch all need a side that
// carries more than one edge. A side carrying exactly one is immune.
console.log("\n4. SHARED SIDES — where slot order can be felt at all\n");
console.log("starter                sides used | carrying 2+   busiest side");

boards.forEach(({ id, laid }) => {
  const perSide = buildSideClaims(laid, lookupIn(laid)).reduce<Map<string, number>>(
    (counted, claim) =>
      counted.set(
        `${claim.nodeId}:${claim.side}`,
        (counted.get(`${claim.nodeId}:${claim.side}`) ?? 0) + 1,
      ),
    new Map(),
  );

  const counts = [...perSide.values()];

  console.log(
    [
      id.padEnd(22),
      String(counts.length).padStart(10),
      " |",
      String(counts.filter((count) => count > 1).length).padStart(12),
      String(Math.max(...counts)).padStart(14),
    ].join(""),
  );
});

// ── 5. One more edge, and what else moved ──────────────────────────────
//
// The edit the reader is most likely to blame the board for, because they are
// looking at the line they just drew and not at the four that moved behind it.
// Every pair of nodes not already joined, one at a time.
console.log("\n5. ONE MORE EDGE — drawn between two cards already on the board\n");
console.log("starter                pairs | existing edges redrawn:  worst   mean   anchor moved");

const withOneMoreEdge = (design: Design): { redrawn: number; shifted: number }[] => {
  const base = drawn(design);
  const baseAnchors = resolveEdgeAttachments(design, lookupIn(design));
  const joined = new Set(design.edges.map((edge) => `${edge.from.node}>${edge.to.node}`));

  return design.nodes.flatMap((from) =>
    design.nodes.flatMap((to) => {
      if (from.id === to.id || joined.has(`${from.id}>${to.id}`)) return [];

      const added: Design = {
        ...design,
        edges: [
          ...design.edges,
          {
            id: "__added__",
            from: { node: from.id },
            to: { node: to.id },
            mode: "sync",
            fanout: 1,
          },
        ],
      };

      const after = resolveEdgeAttachments(added, lookupIn(added));
      const shifted = design.edges.reduce((furthest, edge) => {
        const was = baseAnchors.get(edge.id);
        const now = after.get(edge.id);
        if (!was || !now) return furthest;

        return Math.max(
          furthest,
          Math.hypot(now.from.x - was.from.x, now.from.y - was.from.y),
          Math.hypot(now.to.x - was.to.x, now.to.y - was.to.y),
        );
      }, 0);

      return [{ redrawn: differing(base, drawn(added)).length, shifted }];
    }),
  );
};

boards.forEach(({ id, laid }) => {
  const spread = withOneMoreEdge(laid);
  const redrawn = spread.map((each) => each.redrawn);
  const mean = redrawn.reduce((total, each) => total + each, 0) / Math.max(1, redrawn.length);

  console.log(
    [
      id.padEnd(22),
      String(spread.length).padStart(5),
      " |",
      String(Math.max(...redrawn)).padStart(24),
      String(mean.toFixed(1)).padStart(7),
      String(Math.round(Math.max(...spread.map((each) => each.shifted)))).padStart(15),
    ].join(""),
  );
});

// ── 6. The same two questions on a board with some density ─────────────
console.log("\n6. A DENSER BOARD — the generated tree, auto-laid\n");
console.log("nodes  edges | sides 2+ | nudge: worst  mean | one more edge: worst  mean  anchor");

[13, 25, 49].forEach((size) => {
  const generated = tree(size);
  const design: Design = { ...generated, ...buildLayeredLayout(generated) };
  const positions = resolvePositions(design);
  const base = drawn(design);

  const perSide = buildSideClaims(design, lookupIn(design)).reduce<Map<string, number>>(
    (counted, claim) => {
      const key = `${claim.nodeId}:${claim.side}`;
      return counted.set(key, (counted.get(key) ?? 0) + 1);
    },
    new Map(),
  );

  const nudges = design.nodes.flatMap((node) =>
    [
      { x: GRID, y: 0 },
      { x: 0, y: GRID },
    ].flatMap((delta) => {
      const at = positions.get(node.id);
      if (!at) return [];

      const nudged: Design = {
        ...design,
        layout: {
          ...layoutFrom(positions),
          [node.id]: { x: at.x + delta.x, y: at.y + delta.y },
        },
      };
      const elsewhere = new Set(
        design.edges
          .filter((edge) => edge.from.node !== node.id && edge.to.node !== node.id)
          .map((edge) => edge.id),
      );

      return [differing(base, drawn(nudged)).filter((edgeId) => elsewhere.has(edgeId)).length];
    }),
  );

  // Every pair is O(n squared) designs on a big board, so a sample of the nodes.
  const sampled: Design = { ...design, nodes: design.nodes.slice(0, 8) };
  const added = withOneMoreEdge({ ...design, nodes: sampled.nodes }).slice(0, 60);

  const mean = (values: number[]) =>
    values.reduce((total, each) => total + each, 0) / Math.max(1, values.length);

  console.log(
    [
      String(design.nodes.length).padStart(5),
      String(design.edges.length).padStart(6),
      " |",
      String([...perSide.values()].filter((count) => count > 1).length).padStart(8),
      " |",
      String(Math.max(...nudges)).padStart(12),
      String(mean(nudges).toFixed(1)).padStart(6),
      " |",
      String(Math.max(0, ...added.map((each) => each.redrawn))).padStart(20),
      String(mean(added.map((each) => each.redrawn)).toFixed(1)).padStart(6),
      String(Math.round(Math.max(0, ...added.map((each) => each.shifted)))).padStart(8),
    ].join(""),
  );
});

// ── 7. A hand-placed bend, and an unrelated edge joining its side ──────
//
// `standoff` is `ORTHOGONAL_STUB + index * STUB_PITCH`, so an edge's stub grows
// when another edge sorts ahead of it on the same side. `keptWaypoints` then
// drops every declared waypoint that now lies INSIDE the stub — silently, and
// while the entry stays in the document.
console.log("\n7. A BEND INSIDE A GROWN STUB\n");

const twoCards: Design = {
  schema: "sdc/design@1",
  title: "Bend",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
    { id: "cache", component: "cache.redis", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: 0, y: 0 }, db: { x: 480, y: 0 }, cache: { x: 480, y: -200 } },
};

// A bend the reader slid, 36 units off the card's own edge: outside the
// 24-unit stub it has while alone on that side, INSIDE the 48 it gets the
// moment another edge sorts ahead of it. A node's position is its CENTRE, so
// the card's right edge is at x = 96.
const bent: Design = {
  ...twoCards,
  routes: {
    "api-db": {
      via: [
        { x: 96 + 36, y: -60 },
        { x: 96 + 36, y: -140 },
      ],
    },
  },
};

const withNeighbour: Design = {
  ...bent,
  edges: [
    ...bent.edges,
    { id: "api-cache", from: { node: "api" }, to: { node: "cache" }, mode: "sync", fanout: 1 },
  ],
};

[
  { name: "alone on the side", design: bent },
  { name: "one more edge on it", design: withNeighbour },
].forEach(({ name, design }) => {
  const attachment = resolveEdgeAttachments(design, lookupIn(design)).get("api-db");
  const declared = design.routes?.["api-db"]?.via ?? [];
  const walked = attachment?.bends ?? [];

  console.log(
    [
      name.padEnd(22),
      `stub ${String(attachment?.fromStub ?? 0)}`.padEnd(10),
      `declared ${String(declared.length)}`.padEnd(13),
      `walked ${String(
        findKeptWaypoints(
          declared,
          buildOffsetPoint(
            attachment?.from ?? { x: 0, y: 0 },
            attachment?.fromSide ?? "right",
            attachment?.fromStub ?? 24,
          ),
          attachment?.fromSide ?? "right",
          buildOffsetPoint(
            attachment?.to ?? { x: 0, y: 0 },
            attachment?.toSide ?? "left",
            attachment?.toStub ?? 24,
          ),
          attachment?.toSide ?? "left",
        ).length,
      )}`.padEnd(11),
      `turns drawn ${String(walked.length)}`,
    ].join(""),
  );
});

// ── 8. What a fixed board does when its cards move ────────────────────
//
// Every drop on a port dot writes a side pin, and a fixed side makes `facing` inert for
// that end forever. Nothing on the board says which ends carry one. This is the
// same sweep as part 3, against a board where every end has been fixed to the
// side it currently takes — the state a few minutes of dragging produces.
console.log("\n8. PINNED vs AUTOMATIC — the same sweep, the same board\n");
console.log(
  "starter                | side flips: auto  source  both | card cut: auto  source  both",
);

boards.forEach(({ id, laid }) => {
  const attachments = resolveEdgeAttachments(laid, lookupIn(laid));

  // `connect` writes the source side on every edge somebody drags out, whether
  // or not they aimed anything — so `source` is what an ordinary hand-built
  // board carries, and `both` is what one aimed dot-to-dot carries.
  const pinnedAs = (ends: "source" | "both"): Design => ({
    ...laid,
    routes: Object.fromEntries(
      laid.edges.flatMap((edge) => {
        const attachment = attachments.get(edge.id);
        if (!attachment) return [];

        return [
          [
            edge.id,
            ends === "source"
              ? { from: { side: attachment.fromSide } }
              : { from: { side: attachment.fromSide }, to: { side: attachment.toSide } },
          ] as const,
        ];
      }),
    ),
  });

  const positions = resolvePositions(laid);
  const sweep = (design: Design) =>
    design.nodes.flatMap((node) => {
      const at = positions.get(node.id);
      if (!at) return [];

      const walked = Array.from({ length: 11 }, (_, step) => ({
        ...design,
        layout: {
          ...layoutFrom(positions),
          [node.id]: { x: at.x + GRID * (step - 5), y: at.y },
        },
      }));

      const taken = walked.map(sides);
      const flips = taken.reduce(
        (total, each, index) =>
          index === 0 ? total : total + differing(taken[index - 1] ?? each, each).length,
        0,
      );

      return [{ flips, cut: Math.round(cardCut(walked[10] ?? design)) }];
    });

  const auto = sweep(laid);
  const source = sweep(pinnedAs("source"));
  const both = sweep(pinnedAs("both"));
  const sum = (values: number[]) => values.reduce((total, each) => total + each, 0);

  console.log(
    [
      id.padEnd(22),
      " |",
      String(sum(auto.map((each) => each.flips))).padStart(17),
      String(sum(source.map((each) => each.flips))).padStart(8),
      String(sum(both.map((each) => each.flips))).padStart(6),
      " |",
      String(sum(auto.map((each) => each.cut))).padStart(14),
      String(sum(source.map((each) => each.cut))).padStart(8),
      String(sum(both.map((each) => each.cut))).padStart(6),
    ].join(""),
  );
});
