import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeAnnotations } from "@/board/edge-badges";
import {
  buildEdgeLabelPlacements,
  type EdgeLabelMetrics,
  type EdgeLabelRequest,
} from "@/board/edge-label-placement";
import { resolvePositions } from "@/board/layout";
import { getFooterBounds, getFooterDrop } from "@/board/node-frame";
import { BODY_INSET } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA, type Projector } from "@/board/projection";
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

const toScreenBox = (projector: Projector, position: { x: number; y: number }): ScreenRect => {
  const footer = getFooterBounds(position);
  const first = projector.project({ x: footer.minX, y: footer.minY });
  const second = projector.project({ x: footer.maxX, y: footer.maxY });

  return {
    minX: Math.min(first.x, second.x),
    maxX: Math.max(first.x, second.x),
    minY: Math.min(first.y, second.y),
    maxY: Math.max(first.y, second.y),
  };
};

const isOverlapping = (left: ScreenRect, right: ScreenRect): boolean =>
  left.minX < right.maxX &&
  left.maxX > right.minX &&
  left.minY < right.maxY &&
  left.maxY > right.minY;

const buildStarterObstacles = (design: Design, footerDropUnits: number) => {
  const positions = resolvePositions(design);
  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const attachments = resolveEdgeAttachments(design, (nodeId) => {
    const position = positions.get(nodeId);
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return position && { position, component: node && COMPONENT_REGISTRY.get(node.componentId) };
  });
  const built = buildEdgeAnnotationObstacles({
    design,
    attachments,
    cards: [...positions.values()].map((position) => ({ position, footerDropUnits })),
    edgeBadges: new Map(),
    projector,
    screen: SCREEN,
    coveredBottomPx: 0,
  });
  const footers = [...positions.values()].map((position) => toScreenBox(projector, position));

  return { ...built, footers };
};

describe("an edge label and a footer", () => {
  it.each(starters)("keeps every open footer of $id clear", (scenario: Scenario) => {
    const { obstacles, footers } = buildStarterObstacles(toDesign(scenario), getFooterDrop(1));

    expect(obstacles.boxes).toEqual(expect.arrayContaining(footers));
  });

  it.each(starters)("leaves the band of a shut footer of $id free", (scenario: Scenario) => {
    const { obstacles, footers } = buildStarterObstacles(toDesign(scenario), 0);

    expect(
      obstacles.boxes.filter((box) => footers.some((footer) => isOverlapping(box, footer))),
    ).toEqual([]);
    const reachingIntoFooter = obstacles.cards.filter(
      (card, index) => card.maxY > (footers[index]?.minY ?? Infinity) + 0.001,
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
