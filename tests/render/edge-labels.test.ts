import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { toDrawnAttachments } from "@/board/drawn-attachment";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeAnnotations } from "@/board/edge-badges";
import {
  buildEdgeLabelPlacements,
  type EdgeLabelMetrics,
  type EdgeLabelRequest,
} from "@/board/edge-label-placement";
import { resolvePositions } from "@/board/layout";
import { getFooterBounds, getFooterDrop } from "@/board/node-frame";
import {
  BODY_INSET,
  getStackCount,
  getStackDepth,
  getStackedCardBounds,
} from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA, type Projector, type WorldRect } from "@/board/projection";
import { buildEdgeAnnotationObstacles } from "@/render/edge-labels";

import type { Design } from "kzkt/design/design";
import type { Scenario } from "kzkt/scenario/scenario";

const SCREEN = { width: 1600, height: 900 };

const metrics: EdgeLabelMetrics = {
  getTextWidth: (text) => text.length * 7,
  lineHeight: 12,
  padding: { x: 5, y: 2 },
  gap: 6,
  markGap: 3,
  rowGap: 2,
  relaxedWidth: 200,
  spillWidth: BODY_INSET,
  iconRadius: 10,
};

const starters = [...SCENARIOS.values()].filter((scenario) => scenario.starter);

const toDesign = (scenario: Scenario): Design => {
  if (!scenario.starter) throw new Error("filtered to scenarios with a starter");

  return {
    title: scenario.id,
    nodes: scenario.starter.nodes,
    edges: scenario.starter.edges,
    ...(scenario.starter.layout ? { layout: scenario.starter.layout } : {}),
  };
};

const toScreenBox = (projector: Projector, world: WorldRect): ScreenRect => {
  const first = projector.project({ x: world.minX, y: world.minY });
  const second = projector.project({ x: world.maxX, y: world.maxY });

  return {
    minX: Math.min(first.x, second.x),
    maxX: Math.max(first.x, second.x),
    minY: Math.min(first.y, second.y),
    maxY: Math.max(first.y, second.y),
  };
};

const isEqualBox = (left: ScreenRect, right: ScreenRect): boolean =>
  Math.abs(left.minX - right.minX) < 0.001 &&
  Math.abs(left.maxX - right.maxX) < 0.001 &&
  Math.abs(left.minY - right.minY) < 0.001 &&
  Math.abs(left.maxY - right.maxY) < 0.001;

const isOverlapping = (left: ScreenRect, right: ScreenRect): boolean =>
  left.minX < right.maxX &&
  left.maxX > right.minX &&
  left.minY < right.maxY &&
  left.maxY > right.minY;

const getReplicas = (design: Design, nodeId: string): number =>
  design.nodes.find((node) => node.id === nodeId)?.replicas ?? 1;

const buildStarterObstacles = (design: Design, footerDropUnits: number) => {
  const positions = resolvePositions(design);
  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const attachments = toDrawnAttachments(
    design,
    resolveEdgeAttachments(design, (nodeId) => {
      const position = positions.get(nodeId);
      const node = design.nodes.find((candidate) => candidate.id === nodeId);
      return position && { position, component: node && COMPONENT_REGISTRY.get(node.componentId) };
    }),
    () => footerDropUnits,
    new Map(),
  );
  const built = buildEdgeAnnotationObstacles({
    design,
    attachments,
    cards: [...positions.entries()].map(([nodeId, position]) => ({
      position,
      footerDropUnits,
      stackUnits: getStackDepth(getReplicas(design, nodeId)),
    })),
    edgeBadges: new Map(design.edges.map((edge) => [edge.id, ["finding"] as const])),
    projector,
    screen: SCREEN,
    coveredBottomPx: 0,
  });
  const footers = [...positions.values()].map((position) =>
    toScreenBox(projector, getFooterBounds(position)),
  );
  // Where each card stops being drawn with its footer shut: its own foot, or its stack's.
  const shutBottoms = [...positions.entries()].map(([nodeId, position], index) => {
    const count = getStackCount(getReplicas(design, nodeId));
    const cardBottom = footers[index]?.minY ?? Infinity;
    return count > 0
      ? Math.max(cardBottom, toScreenBox(projector, getStackedCardBounds(position, count - 1)).maxY)
      : cardBottom;
  });

  return { ...built, footers, shutBottoms };
};

describe("an edge label and a footer", () => {
  it.each(starters)("keeps every open footer of $id clear", (scenario: Scenario) => {
    const { obstacles, footers } = buildStarterObstacles(toDesign(scenario), getFooterDrop(1));

    expect(obstacles.boxes).toEqual(expect.arrayContaining(footers));
  });

  it.each(starters)("leaves the band of a shut footer of $id free", (scenario: Scenario) => {
    const { obstacles, footers, shutBottoms } = buildStarterObstacles(toDesign(scenario), 0);

    // Badges may lie in the band. A footer itself is no box while it is shut.
    expect(
      obstacles.boxes.filter((box) => footers.some((footer) => isEqualBox(box, footer))),
    ).toEqual([]);
    const reachingIntoFooter = obstacles.cards.filter(
      (card, index) => card.maxY > (shutBottoms[index] ?? Infinity) + 0.001,
    );
    expect(reachingIntoFooter).toEqual([]);
  });

  it.each(starters)("places no label of $id over an open footer", (scenario: Scenario) => {
    const design = toDesign(scenario);
    const { paths, obstacles, footers } = buildStarterObstacles(design, getFooterDrop(1));
    const requests: EdgeLabelRequest[] = design.edges.flatMap((edge) => {
      const path = paths.get(edge.id);
      const rows = buildEdgeAnnotations(edge);
      return path && rows.length > 0 ? [{ edgeId: edge.id, rows, path }] : [];
    });

    const placements = buildEdgeLabelPlacements(requests, obstacles, metrics);
    const covering = [...placements.entries()].flatMap(([edgeId, placement]) =>
      (placement.clear ?? [])
        .filter((row) => {
          const box = {
            minX: row.centre.x - row.width / 2,
            maxX: row.centre.x + row.width / 2,
            minY: row.centre.y - row.height / 2,
            maxY: row.centre.y + row.height / 2,
          };
          return footers.some((footer) => isOverlapping(box, footer));
        })
        .map((row) => `${edgeId}:${row.key}`),
    );

    expect(covering).toEqual([]);
  });
});

const stackedStarters = starters.filter((scenario) =>
  scenario.starter?.nodes.some((node) => getStackCount(node.replicas) > 0),
);

describe("an edge label and a replica stack", () => {
  it.each(stackedStarters)(
    "keeps the foot of every replica stack of $id clear with its footer shut",
    (scenario: Scenario) => {
      const { obstacles, footers, shutBottoms } = buildStarterObstacles(toDesign(scenario), 0);
      const stackedIndexes = shutBottoms.flatMap((bottom, index) =>
        bottom > (footers[index]?.minY ?? Infinity) + 0.001 ? [index] : [],
      );
      const short = stackedIndexes.filter(
        (index) => (obstacles.cards[index]?.maxY ?? -Infinity) < (shutBottoms[index] ?? 0) - 0.001,
      );

      expect(stackedIndexes.length).toBeGreaterThan(0);
      expect(short).toEqual([]);
    },
  );
});
