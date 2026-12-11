// The other half of the slot question: not "what moved" but "is the drawing good".
//
// `slot-respacing.ts` measures STABILITY — how much of the board an unrelated edit
// redraws. A rule can win that outright by making every edge leave a card from the
// same point, which is stable because there is nothing to move and worse to look at.
// This measures the drawing itself, so the two can be read together.
//
//   pnpm exec tsx docs/evidence/testbeds/slot-quality.ts
//
//   LENGTH  total drawn line, in world units. Shorter is less ink for the same graph.
//   TURNS   corners across every edge. Fewer is a calmer picture.
//   CUT     how much line runs over a card that is not one of its own endpoints.
//
// Nothing here asserts; the numbers go in the note.

import { SCENARIOS } from "kzkt/registry/loader";

import { tree } from "../../../tests/bench/designs";

import { buildLayeredLayout } from "@/board/auto-layout";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
import { components } from "@/components/canvas/registry";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Design } from "kzkt/design/design";
import type { WorldRect } from "@/board/projection";

const lookupIn = (design: Design): EndpointLookup => {
  const positions = resolvePositions(design);
  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
};

const inside = (box: WorldRect, x: number, y: number): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** How much of one straight run lies over `boxes`, sampled every 4 units. */
const cutBy = (
  from: { x: number; y: number },
  to: { x: number; y: number },
  boxes: WorldRect[],
): number => {
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.round(span / 4));
  let over = 0;

  for (let step = 0; step < steps; step++) {
    const at = (step + 0.5) / steps;
    const x = from.x + (to.x - from.x) * at;
    const y = from.y + (to.y - from.y) * at;
    if (boxes.some((box) => inside(box, x, y))) over += span / steps;
  }

  return over;
};

const measure = (design: Design) => {
  const attachments = resolveEdgeAttachments(design, lookupIn(design));
  const positions = resolvePositions(design);
  let length = 0;
  let turns = 0;
  let cut = 0;
  let straight = 0;

  for (const edge of design.edges) {
    const attachment = attachments.get(edge.id);
    if (!attachment) continue;

    const path = buildEdgePath(attachment.from, attachment.to, attachment);
    const others = [...positions]
      .filter(([nodeId]) => nodeId !== edge.from.node && nodeId !== edge.to.node)
      .map(([, at]) => getCardBounds(at));

    turns += Math.max(0, path.length - 2);
    // One distinct coordinate across the run means no jog at all.
    if (new Set(path.map(({ y }) => y)).size === 1 || new Set(path.map(({ x }) => x)).size === 1) {
      straight++;
    }
    path.forEach((point, index) => {
      const previous = path[index - 1];
      if (!previous) return;
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
      cut += cutBy(previous, point, others);
    });
  }

  return { length, turns, cut, straight };
};

const boards: { id: string; design: Design }[] = [
  ...[...SCENARIOS.values()].flatMap((scenario) => {
    const starter = scenario.starter;
    if (!starter) return [];

    const authored: Design = {
      schema: "sdc/design@1",
      title: scenario.id,
      nodes: starter.nodes,
      edges: starter.edges,
      ...(starter.layout ? { layout: starter.layout } : {}),
    };

    return [{ id: scenario.id, design: { ...authored, ...buildLayeredLayout(authored) } }];
  }),
  ...[26, 50].map((size) => {
    const generated = tree(size);
    return {
      id: `tree ${size.toString()}`,
      design: { ...generated, ...buildLayeredLayout(generated) },
    };
  }),
];

console.log("board             edges |   length   turns     cut  straight");
let totals = { length: 0, turns: 0, cut: 0, straight: 0, edges: 0 };
for (const { id, design } of boards) {
  const { length, turns, cut, straight } = measure(design);
  totals = {
    length: totals.length + length,
    turns: totals.turns + turns,
    cut: totals.cut + cut,
    straight: totals.straight + straight,
    edges: totals.edges + design.edges.length,
  };

  console.log(
    `${id.padEnd(17)} ${String(design.edges.length).padStart(5)} | ` +
      `${length.toFixed(0).padStart(8)} ${String(turns).padStart(7)} ${cut.toFixed(0).padStart(7)}` +
      ` ${String(straight).padStart(9)}`,
  );
}
console.log(
  `\nTOTAL             ${String(totals.edges).padStart(5)} | ${totals.length.toFixed(0).padStart(8)} ` +
    `${String(totals.turns).padStart(7)} ${totals.cut.toFixed(0).padStart(7)} ` +
    `${String(totals.straight).padStart(9)}`,
);
