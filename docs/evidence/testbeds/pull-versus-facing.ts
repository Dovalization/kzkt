// If a drag stops fixing the side it was pulled from, where does the edge go?
//
// `scope-board-ux.md` §4 item 2 stops `connect` fixing the source side on every
// edge dragged out of a port. `place-node.ts` fixes the same side on the grow
// path, guarded by `agreesWithPull` — "the pull is an instruction only while the
// drop agrees with it". Dropping the fixed side hands both to `facing`, and N2's last
// clause promises the edge leaves by the side you pulled from.
//
//   pnpm exec tsx docs/evidence/testbeds/pull-versus-facing.ts
//
// Part one: the CLICK path. `landingSpot` places on the side clicked, so the
// question is whether `facing` reads that placement back as the same side.
//
// Part two: the DRAG path, swept over every drop point a hand could reach. For
// each pulled side: how many drops `agreesWithPull` fixes today, and on how many
// of those `facing` would have chosen a DIFFERENT side — which is exactly the
// set where removing the fixed side changes what the board draws.
//
// Nothing here asserts; the numbers go in the note.

import { loadComponentRegistry } from "kzkt/registry/loader";

import { buildEdgeAttachments } from "@/board/edge-anchors";
import { GRID_STEP } from "@/board/grid";
import { getLandingSpot } from "@/board/grow-node";
import { NODE_FOOTPRINT } from "@/board/node-geometry";

import type { EdgeSide } from "kzkt/design/design";
import type { Design } from "kzkt/design/design";
import type { Point } from "@/board/projection";

const components = loadComponentRegistry();
const SIDES: EdgeSide[] = ["right", "left", "top", "bottom"];

const boardWith = (grownAt: Point): Design => ({
  schema: "sdc/design@1",
  title: "Pull versus facing",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "grown", component: "storage.sql", replicas: 1 },
  ],
  edges: [
    { id: "api-grown", from: { node: "api" }, to: { node: "grown" }, mode: "sync", fanout: 1 },
  ],
  layout: { api: { x: 0, y: 0 }, grown: { x: grownAt.x, y: grownAt.y } },
});

/** The side the board picks for the source end, with nothing fixed. */
const automaticSide = (grownAt: Point): EdgeSide | undefined =>
  buildEdgeAttachments(boardWith(grownAt), components).get("api-grown")?.fromSide;

/** `place-node.ts`'s guard, reproduced — the pull is an instruction while the drop agrees. */
const agreesWithPull = (side: EdgeSide, source: Point, at: Point): boolean => {
  switch (side) {
    case "left":
      return at.x < source.x;
    case "right":
      return at.x > source.x;
    case "top":
      return at.y > source.y;
    case "bottom":
      return at.y < source.y;
  }
};

console.log("\n=== 1. the click path: landingSpot, read back by facing ===\n");

const board = boardWith({ x: 0, y: 0 });
SIDES.forEach((side) => {
  const lands = getLandingSpot(board, components, "api", side, GRID_STEP);
  if (!lands) {
    console.log(`  ${side.padEnd(7)} refused`);
    return;
  }

  const chosen = automaticSide(lands);
  console.log(
    `  ${side.padEnd(7)} lands (${lands.x.toString()},${lands.y.toString()})` +
      `  facing → ${(chosen ?? "—").padEnd(7)} ${chosen === side ? "agrees" : "DISAGREES"}`,
  );
});

console.log("\n=== 2. the drag path: every drop point, per pulled side ===\n");

const REACH = 720;
const source: Point = { x: 0, y: 0 };
const drops: Point[] = [];
for (let x = -REACH; x <= REACH; x += GRID_STEP * 2) {
  for (let y = -REACH; y <= REACH; y += GRID_STEP * 2) {
    // A drop inside the source card is not empty board.
    if (Math.abs(x) < NODE_FOOTPRINT.width && Math.abs(y) < NODE_FOOTPRINT.height) continue;
    drops.push({ x, y });
  }
}

console.log(`  ${drops.length.toString()} drop points, ${GRID_STEP * 2} apart, within ${REACH}\n`);
console.log("  pulled   fixed today   of those, facing disagrees   where it disagrees");
console.log("  ------------------------------------------------------------------------");

const disagreements = new Map<string, Point[]>();

SIDES.forEach((side) => {
  const fixed = drops.filter((at) => agreesWithPull(side, source, at));
  const differs = fixed.filter((at) => automaticSide(at) !== side);
  const byChoice = differs.reduce<Map<string, number>>((counts, at) => {
    const chosen = automaticSide(at) ?? "—";
    return counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
  }, new Map());

  disagreements.set(side, differs);

  const share = fixed.length === 0 ? 0 : (differs.length / fixed.length) * 100;
  console.log(
    `  ${side.padEnd(8)} ${fixed.length.toString().padStart(6)}` +
      `        ${differs.length.toString().padStart(6)} (${share.toFixed(0).padStart(2)}%)` +
      `            ${[...byChoice].map(([choice, count]) => `${choice} ${count.toString()}`).join(", ")}`,
  );
});

console.log("\n=== 3. the shape of the disagreement, for one side ===\n");
console.log("  Pulled RIGHT. Rows are y (world +y is up), columns x. `=` facing agrees,");
console.log("  a letter is the side facing picks instead, `.` is outside the fixed set.\n");

const initial: Record<string, string> = { right: "=", left: "L", top: "T", bottom: "B" };
const column = (x: number) => x.toString().padStart(6);
console.log(`        ${[-576, -288, 0, 288, 576].map(column).join("")}`);

for (let y = REACH; y >= -REACH; y -= GRID_STEP * 4) {
  const row = [];
  for (let x = -REACH; x <= REACH; x += GRID_STEP * 2) {
    if (Math.abs(x) < NODE_FOOTPRINT.width && Math.abs(y) < NODE_FOOTPRINT.height) row.push(" ");
    else if (!agreesWithPull("right", source, { x, y })) row.push(".");
    else row.push(initial[automaticSide({ x, y }) ?? "—"] ?? "?");
  }
  console.log(`  ${y.toString().padStart(5)} ${row.join("")}`);
}
