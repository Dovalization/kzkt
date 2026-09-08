// How often a FIXED side stops agreeing with the geometry once cards move.
//
//   pnpm exec tsx docs/evidence/testbeds/stale-sides.ts
//
// Every edge is born fixed as of 2026-09-08, so "nothing ages a fixed side out"
// went from a footnote to a property of every edge on every board. This is the
// rate, measured rather than asserted.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { SCENARIOS } from "kzkt/registry/loader";
import { layeredLayout } from "@/board/auto-layout";
import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { resolvePositions } from "@/board/layout";
import { components } from "@/components/canvas/registry";
import type { Design } from "kzkt/design/design";

const lookup = (d: Design) => {
  const pos = resolvePositions(d);
  return (id: string) => {
    const at = pos.get(id);
    const n = d.nodes.find((x) => x.id === id);
    return at && n ? { position: at, component: components.get(n.component) } : undefined;
  };
};

/** Every edge fixed at the sides it currently takes — the state a board is now born in. */
const asBorn = (d: Design): Design => {
  const anchors = resolveEdgeAnchors(d, lookup(d));
  return {
    ...d,
    routes: Object.fromEntries(
      d.edges.flatMap((e) => {
        const a = anchors.get(e.id);
        if (!a) return [];
        return [
          [e.id, { ...d.routes?.[e.id], from: { side: a.fromSide }, to: { side: a.toSide } }],
        ] as const;
      }),
    ),
  };
};

/** Sides a FREE board would choose right now. */
const naturalSides = (d: Design) => {
  const bare: Design = { ...d, routes: undefined };
  return new Map(
    [...resolveEdgeAnchors(bare, lookup(bare))].map(([id, a]) => [id, `${a.fromSide}|${a.toSide}`]),
  );
};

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
    return [{ id: s.id, design: { ...base, ...layeredLayout(base) } }];
  }),
];
const raw = parse(readFileSync("docs/evidence/testbeds/hand-built-board.yaml", "utf8")) as {
  nodes: Record<string, object>;
  edges: Record<string, object>;
  layout: Design["layout"];
  routes: Design["routes"];
};
boards.push({
  id: "placement-testbed",
  design: {
    schema: "sdc/design@1",
    title: "hand-built",
    nodes: Object.entries(raw.nodes).map(([id, v]) => ({ id, ...(v as object) })),
    edges: Object.entries(raw.edges).map(([id, v]) => ({ id, ...(v as object) })),
    layout: raw.layout,
    routes: raw.routes,
  } as Design,
});

const STRIDE = 144;
console.log(
  "board                 | edges | one move: worst / mean          | stale after a session",
);
for (const { id, design } of boards) {
  const born = asBorn(design);
  const positions = resolvePositions(born);
  const base = Object.fromEntries([...positions].map(([k, v]) => [k, { x: v.x, y: v.y }]));
  const ends = born.edges.length * 2;
  let worst = 0,
    total = 0,
    samples = 0;

  for (const node of born.nodes) {
    const at = positions.get(node.id);
    if (!at) continue;
    for (const axis of ["x", "y"] as const)
      for (const step of [-3, -2, -1, 1, 2, 3]) {
        const moved: Design = {
          ...born,
          layout: {
            ...base,
            [node.id]:
              axis === "x"
                ? { x: at.x + STRIDE * step, y: at.y }
                : { x: at.x, y: at.y + STRIDE * step },
          },
        };
        const natural = naturalSides(moved);
        const stale =
          born.edges.filter((e) => {
            const r = moved.routes?.[e.id];
            return `${r?.from?.side}|${r?.to?.side}` !== natural.get(e.id);
          }).length * 2;
        worst = Math.max(worst, stale);
        total += stale;
        samples++;
      }
  }
  // Cumulative: a board edited over a session, with no repair in between.
  let layout = { ...base };
  const cumulative: number[] = [];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let edit = 1; edit <= 12; edit++) {
    const node = born.nodes[Math.floor(next() * born.nodes.length)];
    const at = layout[node!.id];
    if (at) {
      const axis = next() < 0.5 ? "x" : "y";
      const delta = (Math.floor(next() * 3) + 1) * STRIDE * (next() < 0.5 ? -1 : 1);
      layout = {
        ...layout,
        [node!.id]: axis === "x" ? { x: at.x + delta, y: at.y } : { x: at.x, y: at.y + delta },
      };
    }
    const moved: Design = { ...born, layout };
    const natural = naturalSides(moved);
    cumulative.push(
      born.edges.filter((e) => {
        const r = moved.routes?.[e.id];
        return `${r?.from?.side}|${r?.to?.side}` !== natural.get(e.id);
      }).length * 2,
    );
  }
  const pct = (n: number) => `${Math.round((100 * n) / ends)}%`;
  console.log(
    `${id.padEnd(21)} | ${String(ends).padStart(5)} | ${String(worst).padStart(4)} of ${ends}   ${((100 * total) / (samples * ends)).toFixed(0)}% mean` +
      `  | after 4/8/12 edits: ${pct(cumulative[3] ?? 0)} ${pct(cumulative[7] ?? 0)} ${pct(cumulative[11] ?? 0)}`,
  );
}
