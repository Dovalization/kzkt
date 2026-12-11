// How often a FIXED side stops agreeing with the geometry once cards move.
//
//   pnpm exec tsx docs/evidence/testbeds/stale-sides.ts
//
// The edge default is fixed as of 2026-09-08, so "nothing ages a fixed side out"
// went from a footnote to a property of every edge on every board. This is the
// rate, measured rather than asserted.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { SCENARIOS } from "kzkt/registry/loader";
import { buildLayeredLayout } from "@/board/auto-layout";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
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
  const attachments = resolveEdgeAttachments(d, lookup(d));
  return {
    ...d,
    routes: Object.fromEntries(
      d.edges.flatMap((e) => {
        const a = attachments.get(e.id);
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
    [...resolveEdgeAttachments(bare, lookup(bare))].map(([id, a]) => [
      id,
      `${a.fromSide}|${a.toSide}`,
    ]),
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
    return [{ id: s.id, design: { ...base, ...buildLayeredLayout(base) } }];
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

/** How much card every edge covers, and how much line it takes to get there. */
const drawing = (d: Design): { cut: number; length: number } => {
  const attachments = resolveEdgeAttachments(d, lookup(d));
  const cards = [...resolvePositions(d).values()].map((at) => getCardBounds(at));

  return d.edges.reduce(
    (total, edge) => {
      const a = attachments.get(edge.id);
      if (!a) return total;
      const path = buildEdgePath(a.from, a.to, a);

      return path.reduce((run, point, index) => {
        const previous = path[index - 1];
        if (!previous) return run;
        const horiz = Math.abs(point.x - previous.x) >= Math.abs(point.y - previous.y);
        const covered = cards.reduce((cov, box) => {
          const across = horiz ? previous.y : previous.x;
          const [aLo, aHi] = horiz ? [box.minY, box.maxY] : [box.minX, box.maxX];
          if (across < aLo || across > aHi) return cov;
          const along = horiz ? [previous.x, point.x] : [previous.y, point.y];
          const [sLo, sHi] = horiz ? [box.minX, box.maxX] : [box.minY, box.maxY];
          return (
            cov + Math.max(0, Math.min(Math.max(...along), sHi) - Math.max(Math.min(...along), sLo))
          );
        }, 0);
        return {
          cut: run.cut + covered,
          length: run.length + Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y),
        };
      }, total);
    },
    { cut: 0, length: 0 },
  );
};

const STRIDE = 144;
const harm: string[] = [];
const writes: string[] = [];

/** The side each end is DRAWN on, whatever the sidecar says. */
const sidesOf = (d: Design) =>
  new Map(
    [...resolveEdgeAttachments(d, lookup(d))].map(([id, a]) => [id, `${a.fromSide}|${a.toSide}`]),
  );

/** Ends whose drawn side changed although their own card did not move — what E2 rules out. */
const foreignFlips = (
  d: Design,
  movedId: string,
  before: Map<string, string>,
  after: Map<string, string>,
) =>
  d.edges.reduce((count, edge) => {
    const [wasFrom, wasTo] = (before.get(edge.id) ?? "|").split("|");
    const [isFrom, isTo] = (after.get(edge.id) ?? "|").split("|");
    return (
      count +
      (edge.from.node !== movedId && wasFrom !== isFrom ? 1 : 0) +
      (edge.to.node !== movedId && wasTo !== isTo ? 1 : 0)
    );
  }, 0);
const flips: string[] = [];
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

  const OPPOSITE_SIDE: Record<string, string> = {
    left: "right",
    right: "left",
    top: "bottom",
    bottom: "top",
  };

  /** The narrow rule: keep every fixed side except one the target has crossed away from. */
  const released = (d: Design): Design => {
    const bare: Design = { ...d, routes: undefined };
    const natural = new Map(resolveEdgeAttachments(bare, lookup(bare)));
    return {
      ...d,
      routes: Object.fromEntries(
        d.edges.flatMap((edge) => {
          const route = d.routes?.[edge.id];
          const nat = natural.get(edge.id);
          if (!route || !nat) return [];
          const keep = { ...route };
          if (route.from?.side && OPPOSITE_SIDE[route.from.side] === nat.fromSide) delete keep.from;
          if (route.to?.side && OPPOSITE_SIDE[route.to.side] === nat.toSide) delete keep.to;
          return [[edge.id, keep]] as const;
        }),
      ),
    };
  };

  let narrowFlips = 0;
  for (const node of born.nodes) {
    const at = positions.get(node.id);
    if (!at) continue;
    for (const axis of ["x", "y"] as const) {
      const walk = Array.from({ length: 11 }, (_, s) => ({
        ...born,
        layout: {
          ...base,
          [node.id]:
            axis === "x"
              ? { x: at.x + STRIDE * (s - 5), y: at.y }
              : { x: at.x, y: at.y + STRIDE * (s - 5) },
        },
      }));
      const taken = walk.map((d) => {
        const r = released(d);
        return [...resolveEdgeAttachments(r, lookup(r))].map(
          ([id, a]) => `${id}:${a.fromSide}:${a.toSide}`,
        );
      });
      narrowFlips += taken.reduce(
        (n, each, i) => (i === 0 ? n : n + each.filter((s, j) => s !== taken[i - 1]?.[j]).length),
        0,
      );
    }
  }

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
  /*
   * P1's own shape: a card that MOVES gives up the sides of its own edges.
   *
   * "The board changes what I changed" — so moving a card may re-attach its own
   * lines, and may not touch anybody else's. It ages a side out exactly where
   * somebody is working and nowhere else.
   */
  const releaseOwn = (d: Design, nodeId: string): Design => ({
    ...d,
    routes: Object.fromEntries(
      d.edges.flatMap((edge) => {
        const route = d.routes?.[edge.id];
        if (!route) return [];
        const keep = { ...route };
        if (edge.from.node === nodeId) delete keep.from;
        if (edge.to.node === nodeId) delete keep.to;
        return [[edge.id, keep]] as const;
      }),
    ),
  });

  /*
   * ADR-039's sentence taken literally: the board chooses again for its own ends on the
   * card that moved, and WRITES the choice down. `releaseOwn` is the rule the code has
   * (`movedRoutes`): it deletes the side, the end floats, and a later move of the OTHER
   * card chooses it again. Phase 52's browser check, F2.
   */
  const writeOwn = (d: Design, nodeId: string): Design => {
    const loose = releaseOwn(d, nodeId);
    const attachments = resolveEdgeAttachments(loose, lookup(loose));
    return {
      ...loose,
      routes: Object.fromEntries(
        d.edges.flatMap((edge) => {
          const route = loose.routes?.[edge.id];
          const a = attachments.get(edge.id);
          if (!route || !a) return [];
          const next = { ...route };
          if (edge.from.node === nodeId) next.from = { side: a.fromSide };
          if (edge.to.node === nodeId) next.to = { side: a.toSide };
          return [[edge.id, next]] as const;
        }),
      ),
    };
  };

  // Cumulative: a board edited over a session, with no repair in between.
  let layout = { ...base };
  let owned: Design = born;
  let written: Design = born;
  let foreignReleased = 0;
  let foreignWritten = 0;
  let foreignFree = 0;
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
    if (node) {
      const beforeReleased = sidesOf(owned);
      const beforeWritten = sidesOf(written);
      const beforeFree = sidesOf({ ...born, layout: owned.layout, routes: undefined });
      owned = releaseOwn({ ...owned, layout }, node.id);
      written = writeOwn({ ...written, layout }, node.id);
      foreignReleased += foreignFlips(born, node.id, beforeReleased, sidesOf(owned));
      foreignWritten += foreignFlips(born, node.id, beforeWritten, sidesOf(written));
      foreignFree += foreignFlips(
        born,
        node.id,
        beforeFree,
        sidesOf({ ...born, layout, routes: undefined }),
      );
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
  flips.push(
    `${id.padEnd(21)} | narrow rule reintroduces ${String(narrowFlips).padStart(3)} flips`,
  );

  // Does a stale board DRAW worse? The same twelve edits, held fixed against
  // the same board left floating.
  const after: Design = { ...born, layout };
  const held = drawing(after);
  const free = drawing({ ...after, routes: undefined });

  /*
   * The same board with only the OPPOSITE ends released.
   *
   * A side that merely differs from the natural pick may still draw fine — left
   * against top is a quarter turn. A side pointing the other way is the one that
   * sends a line out past everything and back, so this is the narrow rule: keep
   * every fixed side except the ones whose target has crossed to the far face.
   */
  const OPPOSITE: Record<string, string> = {
    left: "right",
    right: "left",
    top: "bottom",
    bottom: "top",
  };
  const naturalNow = new Map(
    [
      ...resolveEdgeAttachments(
        { ...after, routes: undefined },
        lookup({ ...after, routes: undefined }),
      ),
    ].map(([id, a]) => [id, a]),
  );
  const narrowed: Design = {
    ...after,
    routes: Object.fromEntries(
      after.edges.flatMap((edge) => {
        const route = after.routes?.[edge.id];
        const natural = naturalNow.get(edge.id);
        if (!route || !natural) return [];
        const keep = { ...route };
        if (route.from?.side && OPPOSITE[route.from.side] === natural.fromSide) delete keep.from;
        if (route.to?.side && OPPOSITE[route.to.side] === natural.toSide) delete keep.to;
        return [[edge.id, keep]] as const;
      }),
    ),
  };
  const narrow = drawing(narrowed);
  const ownDrawing = drawing({ ...owned, layout });
  const writtenDrawing = drawing(written);
  writes.push(
    `${id.padEnd(21)} | ${String(foreignReleased).padStart(3)} vs ${String(foreignWritten).padStart(3)} vs ${String(foreignFree).padStart(3)}` +
      `     | line ${String(Math.round(ownDrawing.length)).padStart(6)} vs ${String(Math.round(writtenDrawing.length)).padStart(6)} vs free ${String(Math.round(free.length)).padStart(6)}`,
  );
  harm.push(
    `${id.padEnd(21)} | cut ${String(Math.round(held.cut)).padStart(5)} vs ${String(Math.round(free.cut)).padStart(5)}` +
      ` | line ${String(Math.round(held.length)).padStart(6)} → opp ${String(Math.round(narrow.length)).padStart(6)}` +
      ` → own ${String(Math.round(ownDrawing.length)).padStart(6)} vs free ${String(Math.round(free.length)).padStart(6)}`,
  );
  console.log(
    `${id.padEnd(21)} | ${String(ends).padStart(5)} | ${String(worst).padStart(4)} of ${ends}   ${((100 * total) / (samples * ends)).toFixed(0)}% mean` +
      `  | after 4/8/12 edits: ${pct(cumulative[3] ?? 0)} ${pct(cumulative[7] ?? 0)} ${pct(cumulative[11] ?? 0)}`,
  );
}

console.log("\nAfter the same twelve edits — does a stale board DRAW worse?\n");
console.log(
  "board                 | card cut: fixed vs free | line: all fixed → opposite released vs free",
);
harm.forEach((row: string) => {
  console.log(row);
});

console.log("\nDoes the narrow rule bring the flips back?\n");
flips.forEach((row: string) => {
  console.log(row);
});

console.log("\nF2 — release the moved card's own ends (today) or write the re-chosen side?\n");
console.log(
  "board                 | foreign flips, 12 edits: released vs written vs free | line: released vs written vs free",
);
writes.forEach((row: string) => {
  console.log(row);
});
