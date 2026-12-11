// How many sides in the corpus carry more than one edge — which is the only
// place a slot pin could say anything a side pin does not — and, on those
// sides, which of the dots the board draws a re-pointed end can actually pin.
//
//   pnpm exec tsx docs/evidence/testbeds/side-occupancy.ts
//
// Part one: every shipped starter, as authored and after auto-layout. For each
// side with two or more edges: the count, whether both directions share it
// (↔), and whether two of them head for ONE ROW — the same coordinate along the
// side's axis — which is where the order fell to document order and could draw
// a crossing at the fan.
//
// Part two: every dot `candidateSlots` draws while an end is in the air, let go
// exactly on that dot, resolved the way `finishEdgeEnd` resolved it until
// 2026-09-06 — against `candidateAnchors`, the four side midpoints, within
// `candidateReach`. That is the BEFORE, kept as the record: the release reads
// the `port` hit `pickAt` produced now, which is the dot by construction. See
// scope-slot-control §3.1.
import { SCENARIOS } from "kzkt/registry/loader";

import { buildLayeredLayout } from "@/board/auto-layout";
import { buildSideClaims } from "@/board/edge-attachments";
import { buildCandidatePorts, buildCandidatePortPoints } from "@/board/edge-slots";
import { resolvePositions } from "@/board/layout";
import { getCandidateHitRadius, findNearestCandidatePort } from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { components } from "@/components/canvas/registry";

import type { Design } from "kzkt/design/design";

const starters = (): Design[] =>
  [...SCENARIOS.values()].flatMap((scenario) => {
    const starter = scenario.starter;
    if (!starter) return [];
    return [
      {
        schema: "sdc/design@1",
        title: scenario.id,
        nodes: starter.nodes,
        edges: starter.edges,
        ...(starter.layout ? { layout: starter.layout } : {}),
        ...(starter.routes ? { routes: starter.routes } : {}),
      },
    ];
  });

const lookupFor = (design: Design) => {
  const positions = resolvePositions(design);
  return (nodeId: string) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  };
};

const occupancy = (design: Design) => {
  const claims = buildSideClaims(design, lookupFor(design));
  const bySide = new Map<string, typeof claims>();
  claims.forEach((claim) => {
    const key = `${claim.nodeId}:${claim.side}`;
    bySide.set(key, [...(bySide.get(key) ?? []), claim]);
  });

  const busy = [...bySide].filter(([, sharing]) => sharing.length > 1);
  const oneRow = busy.filter(([, sharing]) => {
    const side = sharing[0]?.side;
    const axis = side === "top" || side === "bottom" ? "x" : "y";
    const coords = sharing.map((claim) => claim.towards[axis]);
    return new Set(coords).size < coords.length;
  });

  return {
    sides: bySide.size,
    busy: busy.map(
      ([key, sharing]) =>
        `${key}×${sharing.length}${new Set(sharing.map((claim) => claim.end)).size > 1 ? "↔" : ""}`,
    ),
    oneRow: oneRow.map(([key]) => key),
    ends: claims.length,
  };
};

console.log(
  "starter                edges ends sides | AUTHORED busy sides           | AUTO-LAID busy sides",
);
starters().forEach((authored) => {
  const laid: Design = { ...authored, ...buildLayeredLayout(authored) };

  const a = occupancy(authored);
  const b = occupancy(laid);
  console.log(
    [
      authored.title.padEnd(22),
      String(authored.edges.length).padStart(5),
      String(a.ends).padStart(5),
      String(a.sides).padStart(6),
      " | ",
      (a.busy.join(" ") || "—").padEnd(30),
      " | ",
      b.busy.join(" ") || "—",
    ].join(""),
  );
  if (a.oneRow.length || b.oneRow.length) {
    console.log(
      `  one row  authored: ${a.oneRow.join(" ") || "—"}   auto-laid: ${b.oneRow.join(" ") || "—"}`,
    );
  }
});

// ── Part two: which drawn dots the re-point release can pin ──────────
const projector = buildProjector(DEFAULT_CAMERA, { width: 1600, height: 1000 });
const tally = { sides: 0, carrying: 0, dots: 0, fixed: 0, dotsOnCarrying: 0, pinnedOnCarrying: 0 };

starters().forEach((design) => {
  const lookup = lookupFor(design);
  design.nodes.forEach((node) => {
    const dots = buildCandidatePortPoints(lookup, node.id);
    const perSide = new Map<string, number>();
    dots.forEach((dot) => perSide.set(dot.side, (perSide.get(dot.side) ?? 0) + 1));
    tally.sides += perSide.size;
    tally.carrying += [...perSide.values()].filter((count) => count > 1).length;

    dots.forEach((dot) => {
      const isCarrying = (perSide.get(dot.side) ?? 0) > 1;
      const reach = getCandidateHitRadius(projector, dot.point);
      const fixed =
        findNearestCandidatePort(buildCandidatePorts(lookup, node.id), dot.point, reach) !==
        undefined;
      tally.dots += 1;
      if (fixed) tally.fixed += 1;
      if (isCarrying) tally.dotsOnCarrying += 1;
      if (isCarrying && fixed) tally.pinnedOnCarrying += 1;
    });
  });
});

console.log();
console.log(
  `at scale ${String(projector.getScaleAt({ x: 0, y: 0 }))}, reach ${String(getCandidateHitRadius(projector, { x: 0, y: 0 }))} world units`,
);
console.log(
  `sides ${String(tally.sides)}, of which ${String(tally.carrying)} already carry an edge`,
);
console.log(
  `dots drawn ${String(tally.dots)}; a re-pointed end let go on one fixes a side at ${String(tally.fixed)}`,
);
console.log(
  `dots on sides already carrying an edge ${String(tally.dotsOnCarrying)}; fixed at ${String(tally.pinnedOnCarrying)}`,
);
