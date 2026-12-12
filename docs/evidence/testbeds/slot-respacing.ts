// E5: when a new edge joins a side, WHAT changes about the edges already on it?
//
// `route-stability.ts` part 5 reports that drawing one edge redraws 1.6 to 2.0
// existing ones. It counts any difference in the drawn polyline, which is the
// right instrument for "what moved" and the wrong one for E5, because E5 does
// not forbid movement. It says:
//
//   "Adding a line to a busy side MAY make room for it. It may not move other
//    lines to attachment points I would not have chosen, and it may not change
//    the shape of a line between two cards I did not touch."
//
// So re-spacing to make room is allowed, and two narrower things are not. This
// splits the redraws into three kinds and counts each:
//
//   SIDE     an existing edge left by one side and now leaves by another
//   SHAPE    same sides, but the path gained or lost a turn
//   SLIDE    same sides, same turns — the anchor moved along the side it had
//
// SIDE and SHAPE are what E5 forbids. SLIDE is what it permits.
//
//   pnpm exec tsx docs/evidence/testbeds/slot-respacing.ts
//
// Nothing here asserts; the numbers go in the note.

import { SCENARIOS } from "kzkt/registry/loader";

import { tree } from "../../../tests/bench/designs";

import { buildLayeredLayout } from "@/board/auto-layout";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { components } from "@/components/canvas/registry";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Design } from "kzkt/design/design";

const lookupIn = (design: Design): EndpointLookup => {
  const positions = resolvePositions(design);
  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.componentId) : undefined };
  };
};

/**
 * The path with collinear points removed, so a corner is a corner.
 *
 * `edgePath` emits stub points that are frequently collinear with what follows, and an
 * extra point on a straight run is the same drawing. Counting raw points would report a
 * shape change where a reader sees none, which is the measurement artefact this whole
 * split exists to avoid.
 */
const corners = (points: readonly { x: number; y: number }[]) =>
  points.filter((point, index) => {
    const before = points[index - 1];
    const after = points[index + 1];
    if (!before || !after) return true;

    const turned =
      (point.x - before.x) * (after.y - point.y) !== (point.y - before.y) * (after.x - point.x);
    return turned;
  });

interface Shape {
  sides: string;
  turns: number;
  path: string;
}

/** Each edge's drawn line, split into the three things E5 distinguishes. */
const shapes = (design: Design): Map<string, Shape> => {
  const attachments = resolveEdgeAttachments(design, lookupIn(design));

  return design.edges.reduce<Map<string, Shape>>((byEdge, edge) => {
    const attachment = attachments.get(edge.id);
    if (!attachment) return byEdge;

    const points = corners(buildEdgePath(attachment.from, attachment.to, attachment));

    return byEdge.set(edge.id, {
      sides: `${attachment.fromSide}|${attachment.toSide}`,
      turns: points.length,
      path: points.map(({ x, y }) => `${x.toFixed(0)},${y.toFixed(0)}`).join(" "),
    });
  }, new Map());
};

type Kind = "side" | "shape" | "slide";

const kindOf = (before: Shape, after: Shape): Kind | undefined => {
  if (before.path === after.path) return undefined;
  if (before.sides !== after.sides) return "side";
  return before.turns === after.turns ? "slide" : "shape";
};

/**
 * Every pair of cards not already joined, each drawn as one more edge, and what
 * that did to the edges already there.
 */
const tally = (design: Design) => {
  const joined = new Set(design.edges.flatMap((edge) => [`${edge.from.nodeId}>${edge.to.nodeId}`]));
  const before = shapes(design);
  const counts: Record<Kind, number> = { side: 0, shape: 0, slide: 0 };
  /** How the turn count moved on a SHAPE change, keyed `before->after`. */
  const turns = new Map<string, number>();
  let pairs = 0;
  let worstShape = 0;

  for (const from of design.nodes) {
    for (const to of design.nodes) {
      if (from.id === to.id || joined.has(`${from.id}>${to.id}`)) continue;
      pairs++;

      const after = shapes({
        ...design,
        edges: [
          ...design.edges,
          {
            id: "__new",
            from: { nodeId: from.id },
            to: { nodeId: to.id },
            mode: "sync",
            fanout: 1,
          },
        ],
      });

      let forbidden = 0;
      for (const [edgeId, was] of before) {
        const now = after.get(edgeId);
        const kind = now && kindOf(was, now);
        if (!kind) continue;
        counts[kind]++;
        if (kind === "shape" && now) {
          const move = `${String(was.turns)}->${String(now.turns)}`;
          turns.set(move, (turns.get(move) ?? 0) + 1);
        }
        if (kind !== "slide") forbidden++;
      }
      worstShape = Math.max(worstShape, forbidden);
    }
  }

  return { pairs, counts, worstShape, turns };
};

const boards: { id: string; design: Design }[] = [
  ...[...SCENARIOS.values()].flatMap((scenario) => {
    const starter = scenario.starter;
    if (!starter) return [];

    const authored: Design = {
      title: scenario.id,
      nodes: starter.nodes,
      edges: starter.edges,
      ...(starter.layout ? { layout: starter.layout } : {}),
    };

    return [{ id: scenario.id, design: { ...authored, ...buildLayeredLayout(authored) } }];
  }),
  ...[14, 26, 50].map((size) => {
    const generated = tree(size);
    return {
      id: `tree ${size.toString()}`,
      design: { ...generated, ...buildLayeredLayout(generated) },
    };
  }),
];

console.log("Drawing ONE more edge. What happens to the edges already there?\n");
console.log("board             pairs |  side  shape  slide | per pair: forbidden  allowed | worst");
const everyTurn = new Map<string, number>();
for (const { id, design } of boards) {
  const { pairs, counts, worstShape, turns } = tally(design);
  for (const [move, n] of turns) everyTurn.set(move, (everyTurn.get(move) ?? 0) + n);
  const forbidden = (counts.side + counts.shape) / pairs;
  const allowed = counts.slide / pairs;

  console.log(
    `${id.padEnd(17)} ${String(pairs).padStart(5)} | ${String(counts.side).padStart(5)} ` +
      `${String(counts.shape).padStart(6)} ${String(counts.slide).padStart(6)} | ` +
      `${forbidden.toFixed(2).padStart(17)} ${allowed.toFixed(2).padStart(8)} | ` +
      `${String(worstShape).padStart(5)}`,
  );
}
console.log("\nside/shape are what E5 forbids. slide is what it permits.");

/*
 * A polyline of 2 points is a straight line. 4 is one jog, 6 is two. So a
 * `2->4` is a straight edge gaining a kink because an unrelated edge was drawn.
 */
console.log("\nHow a SHAPE change moved the turn count (points in the polyline):\n");
for (const [move, n] of [...everyTurn].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${move.padEnd(10)} ${String(n).padStart(5)}`);
}

/*
 * The cost side. Fixed ports keep an edge where it is; what they give up is that a
 * side's fan is no longer symmetric about the side's centre. This measures how far
 * off-centre a fan sits, per busy side, in world units.
 */
const offCentre = (design: Design): number[] => {
  const attachments = resolveEdgeAttachments(design, lookupIn(design));
  const positions = resolvePositions(design);
  const bySide = new Map<string, number[]>();

  for (const edge of design.edges) {
    const attachment = attachments.get(edge.id);
    if (!attachment) continue;

    for (const [node, side, at] of [
      [edge.from.nodeId, attachment.fromSide, attachment.from],
      [edge.to.nodeId, attachment.toSide, attachment.to],
    ] as const) {
      const centre = positions.get(node);
      if (!centre) continue;

      const vertical = side === "left" || side === "right";
      const offset = vertical ? at.y - centre.y : at.x - centre.x;
      const key = `${node}:${side}`;
      bySide.set(key, [...(bySide.get(key) ?? []), offset]);
    }
  }

  return [...bySide.values()]
    .filter((offsets) => offsets.length > 1)
    .map((offsets) => Math.abs(offsets.reduce((sum, at) => sum + at, 0) / offsets.length));
};

console.log("\nHow far off-centre a busy side's fan sits (world units):\n");
console.log("board             busy sides   mean   worst");
for (const { id, design } of boards) {
  const drift = offCentre(design);
  const mean = drift.length === 0 ? 0 : drift.reduce((sum, at) => sum + at, 0) / drift.length;
  const worst = drift.length === 0 ? 0 : Math.max(...drift);

  console.log(
    `${id.padEnd(17)} ${String(drift.length).padStart(10)} ${mean.toFixed(1).padStart(6)} ` +
      `${worst.toFixed(0).padStart(7)}`,
  );
}
