// Where a card goes, and what else it decides.
//
// The node half of `route-stability.ts`. Six measurements, each isolating one
// mechanism in the placement path.
//
//   pnpm exec tsx docs/evidence/testbeds/node-stability.ts
//
//   1. CLICK REGIONS   where two cards' hit areas overlap, and who wins
//   2. MULTI-DRAG      whether a selection keeps its shape when it moves
//   3. ON THE LADDER   how many authored positions are on the grid
//   4. ARRANGE         the layout's own positions against the snapped ones
//   5. OVERLAP         cards sitting on top of each other, today
//   6. GROW            how often a port click has nowhere to put a node
import { SCENARIOS } from "kzkt/registry/loader";

import { buildFlowArrangement } from "@/board/arrange";
import { buildLayeredLayout } from "@/board/auto-layout";
import { resolveEdgeAttachments } from "@/board/edge-anchors";
import { buildEdgePath } from "@/board/edge-geometry";
import { GRID_STEP, SNAP_STEPS, snapPoint } from "@/board/grid";
import { getLandingSpot } from "@/board/grow-node";
import { resolvePositions } from "@/board/layout";
import { drawnNodeBounds, drawnNodeExtent } from "@/board/node-frame";
import { NODE_FOOTPRINT, nodeBounds } from "@/board/node-geometry";
import { components } from "@/components/canvas/registry";

import type { EndpointLookup } from "@/board/edge-anchors";
import type { EdgeSide } from "@/board/picking";
import type { WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const overlaps = (one: WorldRect, other: WorldRect): boolean =>
  one.minX < other.maxX && one.maxX > other.minX && one.minY < other.maxY && one.maxY > other.minY;

const lookupIn = (design: Design): EndpointLookup => {
  const positions = resolvePositions(design);
  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((each) => each.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
};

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

const boards = starters();

// ── 1. Where two cards' click regions overlap ──────────────────────────
//
// `pickAt` tests `drawnNodeBounds`, which is the card plus the name above it and
// the badge row below — 26 units up and 29 down. Two cards closer than 55 apart
// vertically therefore have a band belonging to both, resolved by draw order
// rather than by which one the pointer is nearer.
console.log("1. CLICK REGIONS — the card, plus the name above and the marks below\n");
console.log(
  `card ${String(NODE_FOOTPRINT.height)} tall, drawn extent ${String(drawnNodeExtent().height)} — so ` +
    `${String(drawnNodeExtent().height - NODE_FOOTPRINT.height)} units of it are outside the card`,
);

// Read from `landingSpot` rather than restating its arithmetic, which is how the
// gesture and the layout came to disagree in the first place.
const grownAbove = getLandingSpot(
  {
    schema: "sdc/design@1",
    title: "One",
    nodes: [{ id: "one", component: "compute.app_server", replicas: 1 }],
    edges: [],
    layout: { one: { x: 0, y: 0 } },
  },
  components,
  "one",
  "top",
  GRID_STEP,
);
const grownGap = (grownAbove?.y ?? 0) - drawnNodeExtent().height;

console.log(
  `a node grown above another sits ${String(grownAbove?.y ?? 0)} centre to centre, which leaves ` +
    `${String(grownGap)} between what the two DRAW\n`,
);
console.log("starter                pairs overlapping: faces  click regions");

boards.forEach(({ id, laid }) => {
  const placed = [...resolvePositions(laid).values()];
  const pairs = placed.flatMap((one, index) =>
    placed.slice(index + 1).map((other) => [one, other] as const),
  );

  const faces = pairs.filter(([one, other]) => overlaps(nodeBounds(one), nodeBounds(other))).length;
  const regions = pairs.filter(([one, other]) =>
    overlaps(drawnNodeBounds(one), drawnNodeBounds(other)),
  ).length;

  console.log([id.padEnd(22), String(faces).padStart(24), String(regions).padStart(15)].join(""));
});

// ── 2. Does a selection keep its shape when it moves? ──────────────────
//
// `nodeDragCommands` snaps each node's own destination, so two nodes at
// different phases of the grid converge on the same one. Nothing puts them back.
console.log("\n2. MULTI-DRAG — two cards, one of them off the ladder\n");
console.log("step | offset before | dragged one step | offset after");

SNAP_STEPS.forEach((step) => {
  const offset = step / 2;
  const before = { x: 0, y: 0 };
  const other = { x: offset, y: 0 };

  const movedBefore = snapPoint({ x: before.x + step, y: before.y }, step);
  const movedOther = snapPoint({ x: other.x + step, y: other.y }, step);

  console.log(
    [
      String(step).padStart(4),
      " |",
      String(offset).padStart(14),
      " |",
      `+${String(movedBefore.x - before.x)} and +${String(movedOther.x - other.x)}`.padStart(17),
      " |",
      String(movedOther.x - movedBefore.x).padStart(13),
    ].join(""),
  );
});

// ── 3. How many authored positions are already on the ladder ───────────
console.log("\n3. ON THE LADDER — authored positions against each snap step\n");
console.log("starter                nodes | on 12   on 24   on 48   on 96");

boards.forEach(({ id, authored }) => {
  const placed = [...resolvePositions(authored).values()];
  const on = (step: (typeof SNAP_STEPS)[number]) =>
    placed.filter((at) => at.x % step === 0 && at.y % step === 0).length;

  console.log(
    [
      id.padEnd(22),
      String(placed.length).padStart(5),
      " |",
      String(on(12)).padStart(5),
      String(on(24)).padStart(8),
      String(on(48)).padStart(8),
      String(on(96)).padStart(8),
    ].join(""),
  );
});

// ── 4. The arrange's own positions, against the ones it lands on ───────
//
// `arrangeCommands` dispatches both halves of an arrange: `movesTo` SNAPS the
// positions, and the `routes` beside them USED to be computed from the unsnapped
// ones. As of Phase 48.5 the layout lands on the ladder itself, at the step it is
// given, so this section is the witness that the snap then moves nothing.
// So the corridors the layout reserved are measured against cards that are not
// quite where it put them.
console.log("\n4. ARRANGE — the layout's positions against the snapped ones\n");
console.log(
  "starter                step | cards moved off | worst shift | card cut: laid  snapped",
);

const cardCut = (design: Design): number => {
  const anchors = resolveEdgeAttachments(design, lookupIn(design));
  const cards = [...resolvePositions(design).values()].map((at) => nodeBounds(at));

  return design.edges.reduce((total, edge) => {
    const attachment = anchors.get(edge.id);
    if (!attachment) return total;

    const path = buildEdgePath(attachment.from, attachment.to, attachment);
    return path.reduce((running, point, index) => {
      const previous = path[index - 1];
      if (!previous) return running;

      const isHorizontal = Math.abs(point.x - previous.x) >= Math.abs(point.y - previous.y);
      const across = isHorizontal ? previous.y : previous.x;
      const along = isHorizontal ? [previous.x, point.x] : [previous.y, point.y];

      return (
        running +
        cards.reduce((covered, box) => {
          const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
          if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return covered;

          const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];
          const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
          const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);
          return covered + Math.max(0, high - low);
        }, 0)
      );
    }, total);
  }, 0);
};

boards.forEach(({ id, authored }) => {
  const positions = resolvePositions(authored);
  const ids = authored.nodes.map((node) => node.id);

  [GRID_STEP, 96].forEach((step) => {
    const { moved, routes } = buildFlowArrangement(
      authored,
      positions,
      ids,
      step as (typeof SNAP_STEPS)[number],
    );

    const asLaid: Design = {
      ...authored,
      layout: Object.fromEntries([...moved].map(([nodeId, at]) => [nodeId, { x: at.x, y: at.y }])),
      routes: Object.fromEntries(routes),
    };

    const snapped: Design = {
      ...asLaid,
      layout: Object.fromEntries(
        [...moved].map(([nodeId, at]) => {
          const on = snapPoint(at, step as (typeof SNAP_STEPS)[number]);
          return [nodeId, { x: on.x, y: on.y }];
        }),
      ),
    };

    const shifted = [...moved].reduce((furthest, [, at]) => {
      const on = snapPoint(at, step as (typeof SNAP_STEPS)[number]);
      return Math.max(furthest, Math.hypot(on.x - at.x, on.y - at.y));
    }, 0);

    const offLadder = [...moved].filter(([, at]) => {
      const on = snapPoint(at, step as (typeof SNAP_STEPS)[number]);
      return on.x !== at.x || on.y !== at.y;
    }).length;

    console.log(
      [
        (step === GRID_STEP ? id : "").padEnd(22),
        String(step).padStart(4),
        " |",
        `${String(offLadder)} of ${String(moved.size)}`.padStart(16),
        " |",
        String(Math.round(shifted)).padStart(12),
        " |",
        String(Math.round(cardCut(asLaid))).padStart(15),
        String(Math.round(cardCut(snapped))).padStart(9),
      ].join(""),
    );
  });
});

// ── 5. Cards on top of each other, today ───────────────────────────────
//
// Nothing prevents it: every position is legal, and a drop lands where it was
// let go. This is what the corpus does with that freedom.
console.log("\n5. OVERLAP — cards sitting on top of each other\n");
console.log("starter                as authored | auto-laid | closest pair (faces)");

boards.forEach(({ id, authored, laid }) => {
  const count = (design: Design) => {
    const placed = [...resolvePositions(design).values()];
    return placed.flatMap((one, index) =>
      placed.slice(index + 1).filter((other) => overlaps(nodeBounds(one), nodeBounds(other))),
    ).length;
  };

  const placed = [...resolvePositions(laid).values()];
  const closest = placed.reduce((nearest, one, index) => {
    return placed.slice(index + 1).reduce((best, other) => {
      const gap = Math.max(
        Math.abs(one.x - other.x) - NODE_FOOTPRINT.width,
        Math.abs(one.y - other.y) - NODE_FOOTPRINT.height,
      );
      return Math.min(best, gap);
    }, nearest);
  }, Number.POSITIVE_INFINITY);

  console.log(
    [
      id.padEnd(22),
      String(count(authored)).padStart(11),
      String(count(laid)).padStart(12),
      String(Math.round(closest)).padStart(22),
    ].join(""),
  );
});

// ── 6. A port click with nowhere to put the node ───────────────────────
//
// `landingSpot` refuses a direction whose spot is taken and the palette then
// asks where instead. This is the house precedent for not allowing an overlap:
// refuse and ask, never push a neighbour aside.
console.log("\n6. GROW — port clicks whose direction is already occupied\n");
console.log("starter                directions | blocked | blocked by the source's own neighbours");

boards.forEach(({ id, laid }) => {
  const asked = laid.nodes.flatMap((node) =>
    (["top", "right", "bottom", "left"] as EdgeSide[]).map((side) => ({
      side,
      lands: getLandingSpot(laid, components, node.id, side, GRID_STEP),
    })),
  );

  const blocked = asked.filter(({ lands }) => lands === undefined);

  console.log(
    [
      id.padEnd(22),
      String(asked.length).padStart(11),
      " |",
      String(blocked.length).padStart(8),
      " |",
      `${String(Math.round((100 * blocked.length) / asked.length))}%`.padStart(38),
    ].join(""),
  );
});

// ── 7. The clearance a board actually has ──────────────────────────────
//
// `PLACEMENT.md` N4 asks for a minimum distance between nodes, measured on the
// DRAWN extent. This is what the board produces today: as authored, as the
// layout computes it, and as the layout lands after `movesTo` snaps it.
console.log("\n7. CLEARANCE — the smallest gap between two drawn extents\n");
console.log("starter                authored | laid | snapped 24 | snapped 48 | snapped 96");

/** The smallest gap between any two nodes' drawn extents, on the closer axis. */
const clearance = (design: Design): number => {
  const placed = [...resolvePositions(design).values()];

  return placed.reduce((nearest, one, index) => {
    return placed.slice(index + 1).reduce((best, other) => {
      const boxes = [drawnNodeBounds(one), drawnNodeBounds(other)] as const;
      const apartX = Math.max(boxes[0].minX - boxes[1].maxX, boxes[1].minX - boxes[0].maxX);
      const apartY = Math.max(boxes[0].minY - boxes[1].maxY, boxes[1].minY - boxes[0].maxY);

      // Two boxes clear each other when EITHER axis separates them, so the gap
      // is the larger of the two — negative means they overlap.
      return Math.min(best, Math.max(apartX, apartY));
    }, nearest);
  }, Number.POSITIVE_INFINITY);
};

boards.forEach(({ id, authored }) => {
  const positions = resolvePositions(authored);
  const ids = authored.nodes.map((node) => node.id);
  const laidAt = (step: (typeof SNAP_STEPS)[number]) =>
    buildFlowArrangement(authored, positions, ids, step).moved;
  const moved = laidAt(GRID_STEP);

  const at = (layout: Map<string, { x: number; y: number }>): Design => ({
    ...authored,
    layout: Object.fromEntries([...layout].map(([id, on]) => [id, { x: on.x, y: on.y }])),
  });

  // Laid at the step, then snapped at it — which is now the identity, and the
  // column is the witness that it is.
  const snappedAt = (step: (typeof SNAP_STEPS)[number]) =>
    at(new Map([...laidAt(step)].map(([nodeId, on]) => [nodeId, snapPoint(on, step)])));

  console.log(
    [
      id.padEnd(22),
      String(Math.round(clearance(authored))).padStart(8),
      " |",
      String(Math.round(clearance(at(moved)))).padStart(5),
      " |",
      String(Math.round(clearance(snappedAt(24)))).padStart(11),
      " |",
      String(Math.round(clearance(snappedAt(48)))).padStart(11),
      " |",
      String(Math.round(clearance(snappedAt(96)))).padStart(11),
    ].join(""),
  );
});
