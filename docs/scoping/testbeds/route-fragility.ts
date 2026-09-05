// How well does the router do on boards a HUMAN arranged, and how well does it
// hold when one is nudged?
//
// `docs/scoping/scope-layered-layout.md` §9 named this as the measurement that
// decides whether the interactive router is the real job: "if most boards in use
// are hand-arranged, the layout work buys a button nobody presses."
//
//   pnpm exec tsx docs/scoping/testbeds/route-fragility.ts
//
// Two parts, and they say opposite things. Every shipped starter measured as
// AUTHORED and again after auto-layout — where four of five route clean. Then
// every single-node drag from a clean auto-laid board, excluding the ones that
// leave two cards overlapping, which is the user making a mess rather than the
// router failing.
import { SCENARIOS } from "kzkt/registry/loader";

import { layeredLayout } from "@/board/auto-layout";
import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgePath } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { nodeHitBounds } from "@/board/node-frame";
import { nodeBounds } from "@/board/node-geometry";
import { components } from "@/components/canvas/registry";

import type { Point, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const overlapAlong = (from: Point, to: Point, box: WorldRect): number => {
  const isHorizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const along = isHorizontal ? [from.x, to.x] : [from.y, to.y];
  const across = isHorizontal ? from.y : from.x;
  const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
  const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];
  if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return 0;
  const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
  const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);
  return Math.max(0, high - low);
};

const coverage = (design: Design) => {
  const positions = resolvePositions(design);
  const lookup = (nodeId: string) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
  const anchors = resolveEdgeAnchors(design, lookup);
  const cards = [...positions.values()].map((at) => nodeBounds(at));
  const fulls = [...positions.values()].map((at) => nodeHitBounds(at));

  return design.edges.reduce(
    (total, edge) => {
      const attachment = anchors.get(edge.id);
      if (!attachment) return total;
      const path = edgePath(attachment.from, attachment.to, {
        fromSide: attachment.fromSide,
        toSide: attachment.toSide,
        ...(attachment.via ? { via: attachment.via } : {}),
      });

      return path.reduce((running, point, index) => {
        const previous = path[index - 1];
        if (!previous) return running;
        return {
          card: running.card + cards.reduce((v, b) => v + overlapAlong(previous, point, b), 0),
          full: running.full + fulls.reduce((v, b) => v + overlapAlong(previous, point, b), 0),
        };
      }, total);
    },
    { card: 0, full: 0 },
  );
};

console.log("starter                nodes  edges | AS AUTHORED        | AUTO-LAID");
console.log("                                    | card cut  band     | card cut  band");
[...SCENARIOS.values()].forEach((scenario) => {
  const starter = scenario.starter;
  if (!starter) return;

  const authored: Design = {
    schema: "sdc/design@1",
    title: scenario.id,
    nodes: starter.nodes,
    edges: starter.edges,
    ...(starter.layout ? { layout: starter.layout } : {}),
  };
  const laid: Design = { ...authored, ...layeredLayout(authored) };

  const a = coverage(authored);
  const b = coverage(laid);
  console.log(
    [
      scenario.id.padEnd(22),
      String(authored.nodes.length).padStart(5),
      String(authored.edges.length).padStart(6),
      " |",
      String(Math.round(a.card)).padStart(9),
      String(Math.round(a.full - a.card)).padStart(6),
      "    |",
      String(Math.round(b.card)).padStart(9),
      String(Math.round(b.full - b.card)).padStart(6),
    ].join(""),
  );
});

// ── Which edge cuts, and what a DRAG does to a clean board ──────────
const perEdge = (design: Design) => {
  const positions = resolvePositions(design);
  const lookup = (nodeId: string) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
  const anchors = resolveEdgeAnchors(design, lookup);
  const cards = [...positions.values()].map((at) => nodeBounds(at));

  return design.edges.flatMap((edge) => {
    const attachment = anchors.get(edge.id);
    if (!attachment) return [];
    const path = edgePath(attachment.from, attachment.to, {
      fromSide: attachment.fromSide,
      toSide: attachment.toSide,
      ...(attachment.via ? { via: attachment.via } : {}),
    });
    const cut = path.reduce((total, point, index) => {
      const previous = path[index - 1];
      if (!previous) return total;
      return total + cards.reduce((v, b) => v + overlapAlong(previous, point, b), 0);
    }, 0);
    return cut > 0 ? [`${edge.from.node}->${edge.to.node}=${String(Math.round(cut))}`] : [];
  });
};

const checkout = [...SCENARIOS.values()].find((s) => s.id === "checkout.fan-out");
if (checkout?.starter) {
  const authored: Design = {
    schema: "sdc/design@1",
    title: "checkout",
    nodes: checkout.starter.nodes,
    edges: checkout.starter.edges,
    ...(checkout.starter.layout ? { layout: checkout.starter.layout } : {}),
  };
  console.log("\ncheckout.fan-out as authored, cutting:", perEdge(authored).join(", "));

  // Every node dragged, one at a time, by one grid step in eight directions,
  // starting from the AUTO-LAID board. How fragile is a clean layout?
  const laid: Design = { ...authored, ...layeredLayout(authored) };
  const steps = [
    [0, 96],
    [0, -96],
    [96, 0],
    [-96, 0],
    [0, 240],
    [0, -240],
    [240, 0],
    [-240, 0],
  ];
  /**
   * Whether two cards are close enough that a route between them has nowhere
   * to go.
   *
   * Not just overlapping. A stub is `ORTHOGONAL_STUB` long and starts ON a
   * card's edge, so two cards less than two stubs apart leave every route
   * between them partly inside one of them — and no amount of searching helps,
   * because the stub length is fixed and the anchor is where it is. That is a
   * layout being too tight, not the router failing, and counting it as a router
   * failure is what the first version of this measurement did.
   */
  const tooTight = (design: Design): boolean => {
    const boxes = [...resolvePositions(design).values()].map((at) => nodeBounds(at));
    const room = 48;
    return boxes.some((left, index) =>
      boxes
        .slice(index + 1)
        .some(
          (right) =>
            left.maxX + room > right.minX &&
            left.minX - room < right.maxX &&
            left.maxY + room > right.minY &&
            left.minY - room < right.maxY,
        ),
    );
  };

  /** Which cuts survive when the layout's own waypoints are dropped. */
  const cutWithoutRoutes = (design: Design): number => coverage({ ...design, routes: {} }).card;

  const trials = laid.nodes.flatMap((node) =>
    steps.map(([dx, dy]) => {
      const at = laid.layout?.[node.id];
      if (!at) return undefined;
      const moved: Design = {
        ...laid,
        layout: { ...laid.layout, [node.id]: { ...at, x: at.x + (dx ?? 0), y: at.y + (dy ?? 0) } },
      };
      const far = Math.max(Math.abs(dx ?? 0), Math.abs(dy ?? 0));
      return {
        far,
        tight: tooTight(moved),
        cut: coverage(moved).card,
        cutIfRoutesDropped: cutWithoutRoutes(moved),
      };
    }),
  );

  [96, 240].forEach((far) => {
    const roomy = trials.filter((trial) => trial && trial.far === far && !trial.tight);
    const cutting = roomy.filter((trial) => (trial?.cut ?? 0) > 0);
    const staleOnly = cutting.filter((trial) => (trial?.cutIfRoutesDropped ?? 0) === 0);

    console.log(
      `drag one node ${String(far)} units, every card still two stubs clear:`,
      `${String(cutting.length)} of ${String(roomy.length)} cut a card`,
      cutting.length > 0
        ? `(${String(staleOnly.length)} of those only because a layout waypoint went stale)`
        : "",
    );
  });

  const tight = trials.filter((trial) => trial?.tight).length;
  console.log(
    `(${String(tight)} of ${String(trials.length)} moves left two cards under two stubs apart, excluded)`,
  );
}
