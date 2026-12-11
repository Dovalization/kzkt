// E15: does any board actually reach the compression a side has?
//
// `slotsAlong` gives each edge on a side a fixed pitch of one grid step until the
// side runs out of room, and then compresses everything to share what there is —
// silently, with no mark saying the side is full. E15 calls that out, and Phase 50
// changed one of its terms: the card went from 144 tall to 192, so a side has 144
// units of span where it had 96.
//
//   pnpm exec tsx docs/evidence/testbeds/side-capacity.ts
//
// Part one is the ceiling as arithmetic. Part two is what the boards we have
// actually put on one side — the shipped starters as authored and auto-laid, and
// the hand-built board, which is the fixture that has twice changed an answer the
// corpus alone got wrong.
//
// Nothing here asserts; the numbers go in the note.

import { readFileSync } from "node:fs";

import { SCENARIOS } from "kzkt/registry/loader";
import { parse } from "yaml";

import { buildLayeredLayout } from "@/board/auto-layout";
import { buildSideClaims } from "@/board/edge-attachments";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
import { DOT_RADIUS } from "@/board/port-geometry";
import { PORT_INSET, buildOffsetsAlong } from "@/board/side-geometry";
import { components } from "@/components/canvas/registry";

import type { Design } from "kzkt/design/design";

const SPAN = (() => {
  const box = getCardBounds({ x: 0, y: 0 });
  return { low: box.minY + PORT_INSET, high: box.maxY - PORT_INSET };
})();

/** The pitch `count` edges on one side actually get. One edge sits alone at any pitch. */
const pitchFor = (count: number): number => {
  if (count < 2) return Infinity;
  const slots = buildOffsetsAlong(SPAN, count);
  return (slots[1] ?? 0) - (slots[0] ?? 0);
};

const stateOf = (count: number): string => {
  const pitch = pitchFor(count);
  if (pitch >= 24) return "full pitch";
  return pitch >= DOT_RADIUS * 2 ? "compressed" : "DOTS TOUCH";
};

/** Every side, with how many ends claim it. */
const sideCounts = (design: Design): Map<string, number> => {
  const positions = resolvePositions(design);
  const lookup = (id: string) => {
    const position = positions.get(id);
    const node = design.nodes.find((each) => each.id === id);
    return position && node ? { position, component: components.get(node.component) } : undefined;
  };

  return buildSideClaims(design, lookup).reduce<Map<string, number>>((counts, claim) => {
    const key = `${claim.nodeId}:${claim.side}`;
    return counts.set(key, (counts.get(key) ?? 0) + 1);
  }, new Map());
};

const boards = (): { id: string; design: Design }[] => {
  const starters = [...SCENARIOS.values()].flatMap((scenario) => {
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

    return [
      { id: `${scenario.id} (authored)`, design: authored },
      { id: `${scenario.id} (laid)`, design: { ...authored, ...buildLayeredLayout(authored) } },
    ];
  });

  /*
   * The file format keys its nodes and edges by id; a `Design` in memory holds arrays.
   * Converted here rather than run through the format reader, which is what
   * `stale-sides.ts` does with the same file — this needs the shape, not the migration.
   */
  const raw = parse(readFileSync("docs/evidence/testbeds/hand-built-board.yaml", "utf8")) as {
    nodes: Record<string, object>;
    edges: Record<string, object>;
    layout: Design["layout"];
    routes: Design["routes"];
  };

  const hand: Design = {
    schema: "sdc/design@1",
    title: "hand-built",
    nodes: Object.entries(raw.nodes).map(([id, node]) => ({ id, ...node })),
    edges: Object.entries(raw.edges).map(([id, edge]) => ({ id, ...edge })),
    layout: raw.layout,
    routes: raw.routes,
  } as Design;

  return [...starters, { id: "hand-built board", design: hand }];
};

console.log(`A side spans ${(SPAN.high - SPAN.low).toString()} units. What fits:\n`);
console.log("edges  pitch  state");
for (let count = 2; count <= 12; count++) {
  console.log(
    `${String(count).padStart(5)}  ${pitchFor(count).toFixed(1).padStart(5)}  ${stateOf(count)}`,
  );
}

console.log("\nWhat the boards we have actually put on one side:\n");
console.log("board                             busiest side        state");
let worst = 0;
for (const { id, design } of boards()) {
  const counts = [...sideCounts(design).entries()].sort((one, other) => other[1] - one[1]);
  const [side, count] = counts[0] ?? ["—", 0];
  worst = Math.max(worst, count);
  console.log(`${id.padEnd(33)} ${side.padEnd(16)}×${String(count).padEnd(3)} ${stateOf(count)}`);
}
console.log(`\nworst side anywhere: ${worst.toString()} edges — ${stateOf(worst)}`);
