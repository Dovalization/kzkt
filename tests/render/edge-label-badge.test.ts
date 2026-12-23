/**
 * @vitest-environment jsdom
 *
 * A painted badge reads its colour from the stylesheet, which needs a document.
 */
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toDrawnAttachments } from "@/board/drawn-attachment";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { type EdgeBadgeKind } from "@/board/edge-badges";
import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import {
  buildEdgeLabelPlacements,
  type EdgeLabelMetrics,
  getRowBox,
} from "@/board/edge-label-placement";
import { getFooterDrop } from "@/board/node-frame";
import {
  BODY_INSET,
  CREST,
  CREST_RISE,
  getCrestCentre,
  getStackDepth,
} from "@/board/node-geometry";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { buildEdgeAnnotationObstacles, buildEdgeAnnotationRequests } from "@/render/edge-labels";
import { buildEdgeBadges } from "@/render/edge-layer";
import { buildRenderableNodes } from "@/render/graph-layer";
import { forgetThemeColours } from "@/render/theme";

import type { Design } from "kzkt/design/design";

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

beforeEach(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    () => ({ getPropertyValue: () => "#000000" }) as unknown as CSSStyleDeclaration,
  );
  forgetThemeColours();
});

const toDesign = (id: string): Design => {
  const starter = SCENARIOS.get(id)?.starter;
  if (!starter) throw new Error(`the corpus lost ${id}`);

  return {
    title: id,
    nodes: starter.nodes,
    edges: starter.edges,
    ...(starter.layout ? { layout: starter.layout } : {}),
  };
};

/** Region's label beside a finding on its one vertical edge, and the badge the board paints there. */
const placeBesidePaintedBadge = (isFooterOpen: boolean, sessionsDropUnits: number = CREST_RISE) => {
  const starterDesign = toDesign("region.split");
  const sessions = starterDesign.layout?.sessions;
  // The top port of the session cache rides the crest, which takes CREST_RISE from the run.
  // The card sits that far lower, so the run keeps the length that the first test measures.
  const design: Design = {
    ...starterDesign,
    layout: {
      ...starterDesign.layout,
      sessions: { ...sessions, x: sessions?.x ?? 0, y: (sessions?.y ?? 0) - sessionsDropUnits },
    },
  };
  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const getPortDrop = (nodeId: string) => (isFooterOpen && nodeId === "api" ? getFooterDrop(1) : 0);
  const edgeBadges = new Map<string, readonly EdgeBadgeKind[]>([["api-sessions", ["finding"]]]);
  const renderables = buildRenderableNodes(design, COMPONENT_REGISTRY);
  const byId = new Map(renderables.map((node) => [node.id, node]));
  const attachments = toDrawnAttachments(
    design,
    resolveEdgeAttachments(design, (nodeId) => byId.get(nodeId)),
    getPortDrop,
    new Map(),
  );
  const { paths, obstacles } = buildEdgeAnnotationObstacles({
    design,
    attachments,
    cards: renderables.map(({ id, position, replicas }) => ({
      position,
      footerDropUnits: getPortDrop(id),
      stackUnits: getStackDepth(replicas),
    })),
    edgeBadges,
    projector,
    screen: SCREEN,
    coveredBottomPx: 0,
  });
  const requests = buildEdgeAnnotationRequests({
    design,
    attachments,
    paths,
    edgeBadges,
    projector,
  });
  const row = buildEdgeLabelPlacements(requests, obstacles, metrics).get("api-sessions")
    ?.clear?.[0];
  const painted = buildEdgeBadges(design, byId, edgeBadges, new Map(), getPortDrop, new Map())[0];
  if (!row || !painted) throw new Error("fixture: no plate or no painted badge");

  const centre = projector.project(painted.centre);
  const radius = EDGE_BADGE_RADIUS * projector.getScaleAt(painted.centre);

  const sessionsPosition = design.layout?.sessions;
  if (!sessionsPosition) throw new Error("fixture: the starter lost its session cache");
  const crestCentre = projector.project(getCrestCentre(sessionsPosition));

  return {
    crest: { centre: crestCentre, radius: CREST.radius * projector.getScaleAt(sessionsPosition) },
    plate: getRowBox(row),
    badge: {
      minX: centre.x - radius,
      maxX: centre.x + radius,
      minY: centre.y - radius,
      maxY: centre.y + radius,
    },
  };
};

describe("an edge label and the badge the board paints", () => {
  it("sits just above the painted badge on a vertical run", () => {
    const { plate, badge } = placeBesidePaintedBadge(false);

    expect((plate.minX + plate.maxX) / 2).toBeCloseTo((badge.minX + badge.maxX) / 2);
    expect(plate.maxY).toBeCloseTo(badge.minY - metrics.markGap);
  });

  it("never covers the painted badge when the footer opens", () => {
    const { plate, badge } = placeBesidePaintedBadge(true);
    const isOverlapping =
      plate.minX < badge.maxX &&
      plate.maxX > badge.minX &&
      plate.minY < badge.maxY &&
      plate.maxY > badge.minY;

    expect(isOverlapping).toBe(false);
  });

  it("clears the crest of the session cache on the starter as it is laid out", () => {
    const { plate, crest } = placeBesidePaintedBadge(false, 0);
    const nearestX = Math.min(Math.max(crest.centre.x, plate.minX), plate.maxX);
    const nearestY = Math.min(Math.max(crest.centre.y, plate.minY), plate.maxY);
    const distanceToCrest = Math.hypot(nearestX - crest.centre.x, nearestY - crest.centre.y);

    expect(distanceToCrest).toBeGreaterThanOrEqual(crest.radius);
  });
});
