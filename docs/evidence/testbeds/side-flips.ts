// Can the side flip be damped WITHOUT remembering anything?
//
// `facing` is a step function of the two node centres: `isStacked` at one card
// width, `isSideBySide` at one drawn height. One grid step across either
// threshold moves an edge to a different face of the card, which is the largest
// visual discontinuity the board can produce.
//
// Real hysteresis needs the previous attachment, which would make routing depend
// on history rather than on the document — everything else on the board is a pure
// function of the design. So before paying that, this asks whether a PURE change
// to the thresholds removes most of the flips.
//
//   pnpm exec tsx docs/evidence/testbeds/side-flips.ts
//
// Three candidates, each a pure function of two positions:
//
//   today     |dx| < width, |dy| < drawnHeight
//   quantised the same test on centres snapped to the grid first — a flip then
//             needs a whole cell of movement rather than one unit
//   deadband  the stacked/side-by-side test must be cleared by a margin before
//             the axis is allowed to change, resolved toward the WIDER
//             separation, which is a fixed rule rather than a remembered one
import { SCENARIOS } from "kzkt/registry/loader";

import { buildLayeredLayout } from "@/board/auto-layout";
import { GRID_STEP } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import { drawnNodeExtent } from "@/board/node-frame";
import { NODE_FOOTPRINT } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { Design, EdgeSide } from "kzkt/design/design";

/** `facing`, reproduced — the file's own rule, so the baseline is exact. */
const facingToday = (from: Point, towards: Point): EdgeSide => {
  const dx = towards.x - from.x;
  const dy = towards.y - from.y;
  const isSideBySide = Math.abs(dy) < drawnNodeExtent().height;
  const isStacked = Math.abs(dx) < NODE_FOOTPRINT.width;

  if (!isStacked) return dx > 0 ? "right" : "left";
  if (!isSideBySide) return dy > 0 ? "top" : "bottom";

  const reach: Record<EdgeSide, number> = { right: dx, left: -dx, top: dy, bottom: -dy };
  return (["right", "left", "top", "bottom"] as EdgeSide[]).reduce((best, side) =>
    reach[side] > reach[best] ? side : best,
  );
};

/** The same rule, on centres put on the grid first. */
const facingQuantised = (from: Point, towards: Point): EdgeSide => {
  const onGrid = (value: number) => Math.round(value / GRID_STEP) * GRID_STEP;
  return facingToday(
    { x: onGrid(from.x), y: onGrid(from.y) },
    { x: onGrid(towards.x), y: onGrid(towards.y) },
  );
};

/**
 * A deadband around each threshold, resolved toward the axis with more room.
 *
 * Inside the band neither answer is obviously right, so it takes the one the
 * SEPARATION prefers rather than the one the threshold happens to fall on. Still
 * a pure function of the two points — the tie is broken by a ratio, not by what
 * the edge did last.
 */
const facingDeadband =
  (band: number) =>
  (from: Point, towards: Point): EdgeSide => {
    const dx = towards.x - from.x;
    const dy = towards.y - from.y;
    const width = NODE_FOOTPRINT.width;
    const height = drawnNodeExtent().height;

    const clearlyBeside = Math.abs(dx) > width + band;
    const clearlyStacked = Math.abs(dx) < width - band;
    const clearlyApartY = Math.abs(dy) > height + band;
    const clearlyLevel = Math.abs(dy) < height - band;

    // Outside both bands the rule is exactly today's.
    if (clearlyBeside) return dx > 0 ? "right" : "left";
    if (clearlyStacked && clearlyApartY) return dy > 0 ? "top" : "bottom";
    if (clearlyStacked && clearlyLevel) {
      const reach: Record<EdgeSide, number> = { right: dx, left: -dx, top: dy, bottom: -dy };
      return (["right", "left", "top", "bottom"] as EdgeSide[]).reduce((best, side) =>
        reach[side] > reach[best] ? side : best,
      );
    }

    // In a band: take the axis the two cards are further apart on, in units of
    // what a card occupies on that axis.
    return Math.abs(dx) / width >= Math.abs(dy) / height
      ? dx > 0
        ? "right"
        : "left"
      : dy > 0
        ? "top"
        : "bottom";
  };

const RULES = [
  { name: "today", facing: facingToday },
  { name: "quantised", facing: facingQuantised },
  { name: "deadband 12", facing: facingDeadband(12) },
  { name: "deadband 24", facing: facingDeadband(24) },
  { name: "deadband 48", facing: facingDeadband(48) },
] as const;

const starters = (): { id: string; laid: Design }[] =>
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

    return [{ id: scenario.id, laid: { ...authored, ...buildLayeredLayout(authored) } }];
  });

/**
 * Every edge's two sides, over a node swept across the board one step at a time,
 * counting how often an answer changes between consecutive steps.
 */
const flipsUnder = (design: Design, facing: typeof facingToday): number => {
  const positions = resolvePositions(design);

  return design.nodes.reduce((total, node) => {
    const at = positions.get(node.id);
    if (!at) return total;

    return (
      total +
      (
        [
          { x: GRID_STEP, y: 0 },
          { x: 0, y: GRID_STEP },
        ] as const
      ).reduce((perAxis, stride) => {
        const walked = Array.from({ length: 41 }, (_, step) => {
          const moved = new Map(positions);
          moved.set(node.id, {
            x: at.x + stride.x * (step - 20),
            y: at.y + stride.y * (step - 20),
          });

          return design.edges.map((edge) => {
            const from = moved.get(edge.from.node);
            const to = moved.get(edge.to.node);
            if (!from || !to) return "";
            return `${facing(from, to)}|${facing(to, from)}`;
          });
        });

        return (
          perAxis +
          walked.reduce((flips, sides, index) => {
            if (index === 0) return flips;
            const before = walked[index - 1] ?? sides;
            return flips + sides.filter((side, edge) => side !== before[edge]).length;
          }, 0)
        );
      }, 0)
    );
  }, 0);
};

/** How often two rules disagree about a resting board — the cost of changing. */
const disagreementsWith = (design: Design, facing: typeof facingToday): number => {
  const positions = resolvePositions(design);

  return design.edges.filter((edge) => {
    const from = positions.get(edge.from.node);
    const to = positions.get(edge.to.node);
    if (!from || !to) return false;

    return facingToday(from, to) !== facing(from, to) || facingToday(to, from) !== facing(to, from);
  }).length;
};

const boards = starters();

console.log("Side flips over a 40-step sweep of every node, both axes.\n");
console.log(["starter".padEnd(22), ...RULES.map((rule) => rule.name.padStart(13))].join(""));

const totals = new Map(RULES.map((rule) => [rule.name, 0]));

boards.forEach(({ id, laid }) => {
  const counts = RULES.map((rule) => {
    const flips = flipsUnder(laid, rule.facing);
    totals.set(rule.name, (totals.get(rule.name) ?? 0) + flips);
    return flips;
  });

  console.log([id.padEnd(22), ...counts.map((n) => String(n).padStart(13))].join(""));
});

console.log(
  ["TOTAL".padEnd(22), ...RULES.map((rule) => String(totals.get(rule.name)).padStart(13))].join(""),
);

/**
 * The flips that are WRONG rather than merely visible.
 *
 * Dragging a card past another genuinely changes which face an edge should leave
 * by, and that flip is the board being right. What is not right is a flip that
 * REVERSES a step or two later: the same edge on the same face again, after a
 * visible jump away and back. Those are the threshold being crossed twice by a
 * gesture that only meant to go one way.
 */
const reversalsUnder = (design: Design, facing: typeof facingToday): number => {
  const positions = resolvePositions(design);
  const WINDOW = 3;

  return design.nodes.reduce((total, node) => {
    const at = positions.get(node.id);
    if (!at) return total;

    return (
      total +
      (
        [
          { x: GRID_STEP, y: 0 },
          { x: 0, y: GRID_STEP },
        ] as const
      ).reduce((perAxis, stride) => {
        const walked = Array.from({ length: 41 }, (_, step) => {
          const moved = new Map(positions);
          moved.set(node.id, {
            x: at.x + stride.x * (step - 20),
            y: at.y + stride.y * (step - 20),
          });

          return design.edges.map((edge) => {
            const from = moved.get(edge.from.node);
            const to = moved.get(edge.to.node);
            if (!from || !to) return "";
            return `${facing(from, to)}|${facing(to, from)}`;
          });
        });

        return (
          perAxis +
          design.edges.reduce((found, _, edge) => {
            const track = walked.map((sides) => sides[edge] ?? "");

            return (
              found +
              track.filter((side, step) => {
                if (step === 0) return false;
                if (side === track[step - 1]) return false;

                // It changed here. Does it change BACK within the window?
                return track
                  .slice(step + 1, step + 1 + WINDOW)
                  .some((later) => later === track[step - 1]);
              }).length
            );
          }, 0)
        );
      }, 0)
    );
  }, 0);
};

console.log("\nOf those, the ones that REVERSE within three steps — a jump away and back.\n");
console.log(["starter".padEnd(22), ...RULES.map((rule) => rule.name.padStart(13))].join(""));

const reversals = new Map(RULES.map((rule) => [rule.name, 0]));

boards.forEach(({ id, laid }) => {
  const counts = RULES.map((rule) => {
    const found = reversalsUnder(laid, rule.facing);
    reversals.set(rule.name, (reversals.get(rule.name) ?? 0) + found);
    return found;
  });

  console.log([id.padEnd(22), ...counts.map((n) => String(n).padStart(13))].join(""));
});

console.log(
  ["TOTAL".padEnd(22), ...RULES.map((rule) => String(reversals.get(rule.name)).padStart(13))].join(
    "",
  ),
);

console.log("\nEdges drawn on a different side at rest — what changing the rule costs.\n");
console.log(
  [
    "starter".padEnd(22),
    "edges".padStart(6),
    ...RULES.slice(1).map((r) => r.name.padStart(13)),
  ].join(""),
);

boards.forEach(({ id, laid }) => {
  console.log(
    [
      id.padEnd(22),
      String(laid.edges.length).padStart(6),
      ...RULES.slice(1).map((rule) => String(disagreementsWith(laid, rule.facing)).padStart(13)),
    ].join(""),
  );
});
