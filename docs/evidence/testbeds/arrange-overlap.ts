// Where an arrange puts a card on a card outside the selection, and what each repair costs.
//
//   pnpm exec tsx docs/evidence/testbeds/arrange-overlap.ts
//
// F5 in the Phase 52 record: arrangeByFlow moves the laid-out selection back onto its old
// centre, and nothing checks the cards outside it against N4. This arranges subsets of
// every starter and of the hand-built board, as laid out and after a session of edits,
// and prices three repairs: shift the block to the nearest clear spot, refuse, or push
// the outside cards away with spliceRoom's rule.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { SCENARIOS } from "kzkt/registry/loader";
import { buildFlowArrangement } from "@/board/arrange";
import { buildLayeredLayout } from "@/board/auto-layout";
import { getClearanceBetween, MIN_CLEARANCE } from "@/board/clearance";
import { GRID_STEP, snapUp } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

type Positions = ReadonlyMap<string, Point>;

const boards: { id: string; design: Design }[] = [
  ...[...SCENARIOS.values()].flatMap((s) => {
    const st = s.starter;
    if (!st) return [];
    const base: Design = {
      schema: "sdc/design@1",
      title: s.id,
      nodes: st.nodes,
      edges: st.edges,
      ...(st.layout ? { layout: st.layout } : {}),
    };
    return [{ id: s.id, design: { ...base, ...buildLayeredLayout(base) } }];
  }),
];
const raw = parse(readFileSync("docs/evidence/testbeds/hand-built-board.yaml", "utf8")) as {
  nodes: Record<string, object>;
  edges: Record<string, object>;
  layout: Design["layout"];
};
boards.push({
  id: "placement-testbed",
  design: {
    schema: "sdc/design@1",
    title: "hand-built",
    nodes: Object.entries(raw.nodes).map(([id, v]) => ({ id, ...(v as object) })),
    edges: Object.entries(raw.edges).map(([id, v]) => ({ id, ...(v as object) })),
    layout: raw.layout,
  } as Design,
});

let seed = 7;
const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

const neighbours = (design: Design, id: string): string[] =>
  design.edges.flatMap((e) =>
    e.from.node === id ? [e.to.node] : e.to.node === id ? [e.from.node] : [],
  );

/** A session of edits: twelve moves, each kept only if the board stays clear (N4). */
const edited = (design: Design): Design => {
  const layout: NonNullable<Design["layout"]> = Object.fromEntries(
    [...resolvePositions(design)].map(([id, at]) => [id, { x: at.x, y: at.y }]),
  );
  for (let edit = 0; edit < 12; edit++) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const node = design.nodes[Math.floor(next() * design.nodes.length)];
      const at = node ? layout[node.id] : undefined;
      if (!node || !at) continue;
      const delta = (Math.floor(next() * 3) + 1) * 144 * (next() < 0.5 ? -1 : 1);
      const to = next() < 0.5 ? { x: at.x + delta, y: at.y } : { x: at.x, y: at.y + delta };
      const clear = Object.entries(layout).every(
        ([other, where]) => other === node.id || getClearanceBetween(to, where) >= MIN_CLEARANCE,
      );
      if (!clear) continue;
      layout[node.id] = to;
      break;
    }
  }
  return { ...design, layout };
};

/** Each card with its neighbours, and seeded connected groups of two to four. */
const subsets = (design: Design): string[][] => {
  const all = design.nodes.map((n) => n.id);
  const found = new Map<string, string[]>();
  const keep = (ids: string[]) => {
    const unique = [...new Set(ids)].sort();
    if (unique.length >= 2 && unique.length < all.length) found.set(unique.join(","), unique);
  };
  all.forEach((id) => keep([id, ...neighbours(design, id)]));
  for (let draw = 0; draw < 20; draw++) {
    const start = all[Math.floor(next() * all.length)];
    if (!start) continue;
    const size = 2 + Math.floor(next() * 3);
    const group = new Set([start]);
    while (group.size < size) {
      const frontier = [...group]
        .flatMap((id) => neighbours(design, id))
        .filter((id) => !group.has(id));
      const pick = frontier[Math.floor(next() * frontier.length)];
      if (!pick) break;
      group.add(pick);
    }
    keep([...group]);
  }
  return [...found.values()];
};

/** Outside cards that an arranged card now crowds, where the pair was clear before. */
const newlyCrowded = (
  positions: Positions,
  landed: Positions,
  subset: readonly string[],
): string[] => {
  const inside = new Set(subset);
  return [...positions].flatMap(([outside, at]) => {
    if (inside.has(outside)) return [];
    const crowds = subset.some((id) => {
      const was = positions.get(id);
      const is = landed.get(id);
      return (
        !!was &&
        !!is &&
        getClearanceBetween(is, at) < MIN_CLEARANCE &&
        getClearanceBetween(was, at) >= MIN_CLEARANCE
      );
    });
    return crowds ? [outside] : [];
  });
};

const OFFSETS: Point[] = [];
for (let dx = -30; dx <= 30; dx++)
  for (let dy = -30; dy <= 30; dy++) OFFSETS.push({ x: dx * GRID_STEP, y: dy * GRID_STEP });
OFFSETS.sort((one, other) => Math.hypot(one.x, one.y) - Math.hypot(other.x, other.y));

/** Shift: the nearest grid offset at which the arranged block crowds nothing new. */
const shiftDistance = (positions: Positions, landed: Positions, subset: readonly string[]) => {
  for (const offset of OFFSETS) {
    const shifted = new Map(
      [...landed].map(([id, at]) => [id, { x: at.x + offset.x, y: at.y + offset.y }] as const),
    );
    if (newlyCrowded(positions, shifted, subset).length === 0)
      return Math.hypot(offset.x, offset.y) / GRID_STEP;
  }
  return undefined;
};

/** Push: spliceRoom's rule, applied to every crowded outside card, cascading. */
const pushCost = (positions: Positions, landed: Positions, subset: readonly string[]) => {
  const at = new Map(positions);
  landed.forEach((point, id) => at.set(id, point));
  const fixed = new Set(subset);
  const displaced = new Map<string, number>();
  let pushers = [...subset];
  let depth = 0;
  while (pushers.length > 0 && depth < 10) {
    const pushed: string[] = [];
    pushers.forEach((pusher) => {
      const from = at.get(pusher);
      if (!from) return;
      at.forEach((where, other) => {
        if (other === pusher || fixed.has(other)) return;
        const wasFrom = positions.get(pusher);
        const wasOther = positions.get(other);
        const gap = getClearanceBetween(from, where);
        if (
          gap >= MIN_CLEARANCE ||
          !wasFrom ||
          !wasOther ||
          getClearanceBetween(wasFrom, wasOther) < MIN_CLEARANCE
        )
          return;
        const shortfall = snapUp(MIN_CLEARANCE - gap, GRID_STEP);
        const [awayX, awayY] = [where.x - from.x, where.y - from.y];
        const sign = (value: number) => (value < 0 ? -1 : 1);
        at.set(
          other,
          Math.abs(awayY) >= Math.abs(awayX)
            ? { x: where.x, y: where.y + sign(awayY) * shortfall }
            : { x: where.x + sign(awayX) * shortfall, y: where.y },
        );
        displaced.set(other, (displaced.get(other) ?? 0) + shortfall);
        pushed.push(other);
      });
    });
    pushers = [...new Set(pushed)];
    if (pushers.length > 0) depth++;
  }
  return {
    moved: displaced.size,
    steps: [...displaced.values()].reduce((sum, value) => sum + value, 0) / GRID_STEP,
    depth,
    settled: pushers.length === 0,
  };
};

const quantile = (values: readonly number[], q: number): number => {
  const sorted = [...values].sort((one, other) => one - other);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

interface Case {
  board: string;
  state: string;
  subset: string[];
  crowded: string[];
  shift: number | undefined;
  push: ReturnType<typeof pushCost>;
}
const cases: Case[] = [];
let arranges = 0;

console.log("board                 | state        | arranges | F5");
for (const { id, design } of boards) {
  for (const [state, board] of [
    ["as laid out", design],
    ["after edits", edited(design)],
  ] as const) {
    const positions = resolvePositions(board);
    let tried = 0;
    let hits = 0;
    for (const subset of subsets(board)) {
      const { moved } = buildFlowArrangement(board, positions, subset, GRID_STEP);
      if (moved.size === 0) continue;
      tried++;
      const crowded = newlyCrowded(positions, moved, subset);
      if (crowded.length === 0) continue;
      hits++;
      cases.push({
        board: id,
        state,
        subset,
        crowded,
        shift: shiftDistance(positions, moved, subset),
        push: pushCost(positions, moved, subset),
      });
    }
    arranges += tried;
    console.log(
      `${id.padEnd(21)} | ${state.padEnd(12)} | ${String(tried).padStart(8)} | ${String(hits).padStart(3)}`,
    );
  }
}

const percent = (part: number, whole: number) =>
  `${whole === 0 ? 0 : Math.round((100 * part) / whole)}%`;
const shifts = cases.flatMap((c) => (c.shift === undefined ? [] : [c.shift]));
console.log(
  `\n${cases.length} of ${arranges} arranges crowd a card outside the selection (${percent(cases.length, arranges)})`,
);
console.log(
  `outside cards crowded per case: median ${quantile(
    cases.map((c) => c.crowded.length),
    0.5,
  )}, max ${Math.max(0, ...cases.map((c) => c.crowded.length))}`,
);
console.log("\nShift the block to the nearest clear spot");
console.log(`  found within 30 steps: ${shifts.length} of ${cases.length}`);
console.log(
  `  distance in grid steps: median ${quantile(shifts, 0.5).toFixed(1)}, p90 ${quantile(shifts, 0.9).toFixed(1)}, max ${Math.max(0, ...shifts).toFixed(1)}`,
);
console.log("  outside cards moved: 0");
console.log("\nRefuse");
console.log(
  `  arranges refused: ${cases.length} of ${arranges} (${percent(cases.length, arranges)})`,
);
console.log("\nPush the outside cards away (spliceRoom's rule, cascading)");
console.log(
  `  outside cards moved per case: median ${quantile(
    cases.map((c) => c.push.moved),
    0.5,
  )}, max ${Math.max(0, ...cases.map((c) => c.push.moved))}`,
);
console.log(
  `  displacement in grid steps: median ${quantile(
    cases.map((c) => c.push.steps),
    0.5,
  )}, max ${Math.max(0, ...cases.map((c) => c.push.steps))}`,
);
console.log(
  `  cascade depth: max ${Math.max(0, ...cases.map((c) => c.push.depth))}; unsettled after 10 rounds: ${cases.filter((c) => !c.push.settled).length}`,
);
