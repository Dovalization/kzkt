import { fromDesignDocument } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { buildEndpointLookup, resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath } from "@/board/edge-geometry";
import { buildPlacedNodes } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * No drawn edge doubles back, crosses itself or passes through a card, on every design the
 * repository ships: the starters, the case study, the testbeds and the fixtures.
 *
 * A route can look right and still retrace itself along one line, and no render test notices it.
 * The list of known exceptions is checked in both directions, so an edge that gets fixed leaves
 * the list at once.
 */

const repositoryRoot = path.join(import.meta.dirname, "..");

const DESIGN_FILES = [
  "docs/case-study/black-friday-sale.design.yaml",
  "docs/evidence/testbeds/product-audit/checkout-sync.design.yaml",
  "docs/evidence/testbeds/product-audit/checkout-queued.design.yaml",
  "docs/evidence/testbeds/product-audit/filler.design.yaml",
  "docs/evidence/testbeds/product-audit/home-feed-fan-out-on-read.design.yaml",
  "tests/fixtures/complex/commerce.design.yaml",
  "tests/fixtures/complex/feed.design.yaml",
  "tests/fixtures/complex/telemetry.design.yaml",
  "kzkt/checkout.design.yaml",
];

const KNOWN_EXCEPTIONS: Record<string, string> = {
  "home-feed-fan-out-on-read.design.yaml:163601cc-df6e-4500-aa43-496366a75988":
    "the cards are 24 apart, which is less than the footer of the upper card",
  "home-feed-fan-out-on-read.design.yaml:7237d4b9-a822-4fb2-8ce2-3376f6922718":
    "the cards are 24 apart, which is less than the footer of the upper card",
  "commerce.design.yaml:gateway-discovery":
    "the two stub ends meet, and the router puts the middle leg 14 units past them",
  "telemetry.design.yaml:firehose-archiver":
    "the two stub ends meet, and the router puts the middle leg 14 units past them",
};

const buildDesigns = (): { name: string; design: Design }[] => [
  ...[...SCENARIOS].flatMap(([id, scenario]) =>
    scenario.starter
      ? [
          {
            name: `starter:${id}`,
            design: {
              title: id,
              nodes: scenario.starter.nodes,
              edges: scenario.starter.edges,
              ...(scenario.starter.layout ? { layout: scenario.starter.layout } : {}),
            },
          },
        ]
      : [],
  ),
  ...DESIGN_FILES.map((file) => ({
    name: path.basename(file),
    design: fromDesignDocument(
      parseDesignText(readFileSync(path.join(repositoryRoot, file), "utf8")).document,
    ),
  })),
];

const cross = (a: Point, b: Point, c: Point): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

const isCrossing = (first: [Point, Point], second: [Point, Point]): boolean => {
  const [p1, p2] = first;
  const [p3, p4] = second;

  return cross(p3, p4, p1) * cross(p3, p4, p2) < 0 && cross(p1, p2, p3) * cross(p1, p2, p4) < 0;
};

const toSegments = (route: readonly Point[]): [Point, Point][] =>
  route.slice(1).map((point, index) => [route[index] ?? point, point]);

const doublesBack = (route: readonly Point[]): boolean =>
  route.slice(1, -1).some((point, index) => {
    const before = route[index];
    const after = route[index + 2];
    if (!before || !after) return false;
    const inward = { x: point.x - before.x, y: point.y - before.y };
    const outward = { x: after.x - point.x, y: after.y - point.y };

    return (
      inward.x * outward.x + inward.y * outward.y < -1e-9 &&
      Math.abs(inward.x * outward.y - inward.y * outward.x) < 1e-9
    );
  });

const crossesItself = (route: readonly Point[]): boolean => {
  const segments = toSegments(route);

  return segments.some((first, index) =>
    segments.slice(index + 2).some((second) => isCrossing(first, second)),
  );
};

const SAMPLES_PER_SEGMENT = 40;
const CARD_MARGIN_UNITS = 0.5;

const passesThroughCard = (
  route: readonly Point[],
  cards: readonly ReturnType<typeof getCardBounds>[],
): boolean =>
  toSegments(route).some(([from, to]) =>
    Array.from({ length: SAMPLES_PER_SEGMENT - 1 }, (_, index) => index + 1).some((step) => {
      const x = from.x + ((to.x - from.x) * step) / SAMPLES_PER_SEGMENT;
      const y = from.y + ((to.y - from.y) * step) / SAMPLES_PER_SEGMENT;

      return cards.some(
        (card) =>
          x > card.minX + CARD_MARGIN_UNITS &&
          x < card.maxX - CARD_MARGIN_UNITS &&
          y > card.minY + CARD_MARGIN_UNITS &&
          y < card.maxY - CARD_MARGIN_UNITS,
      );
    }),
  );

const findFlaggedEdges = (): Map<string, string[]> => {
  const flagged = new Map<string, string[]>();

  buildDesigns().forEach(({ name, design }) => {
    const attachments = resolveEdgeAttachments(
      design,
      buildEndpointLookup(design, COMPONENT_REGISTRY),
    );
    const cards = buildPlacedNodes(design).map(({ position }) => getCardBounds(position));

    design.edges.forEach((edge) => {
      const attachment = attachments.get(edge.id);
      if (!attachment) return;
      const route = buildEdgePath(attachment.from, attachment.to, attachment);
      const faults = [
        ...(doublesBack(route) ? ["doubles back"] : []),
        ...(crossesItself(route) ? ["crosses itself"] : []),
        ...(passesThroughCard(route, cards) ? ["passes through a card"] : []),
      ];
      if (faults.length > 0) flagged.set(`${name}:${edge.id}`, faults);
    });
  });

  return flagged;
};

describe("the drawn edges of every design the repository ships", () => {
  const flagged = findFlaggedEdges();

  it("reads the designs it checks", () => {
    expect(buildDesigns().length).toBeGreaterThanOrEqual(14);
  });

  it("has no edge that doubles back, crosses itself or passes through a card, but the known ones", () => {
    const unknown = [...flagged].filter(([key]) => KNOWN_EXCEPTIONS[key] === undefined);

    expect(unknown).toEqual([]);
  });

  it("draws the edge from the CDN to the edge cache of the feed starter without doubling back", () => {
    expect(flagged.has("starter:feed.read-path:cdn-edge")).toBe(false);
  });

  it("lists no exception that the board has fixed", () => {
    const fixed = Object.keys(KNOWN_EXCEPTIONS).filter((key) => !flagged.has(key));

    expect(fixed).toEqual([]);
  });
});
