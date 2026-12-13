import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import {
  buildSolvedReplicaCounts,
  toDrawnAttachment,
  toDrawnAttachments,
} from "@/board/drawn-attachment";
import { buildEdgeAttachments } from "@/board/edge-attachments";
import {
  ARROWHEAD_SIZE,
  buildEdgePath,
  EDGE_BADGE_RADIUS,
  getDistanceToEdge,
  getEdgeApexPoint,
  getEdgeBadgeCentre,
  getFlowThrough,
} from "@/board/edge-geometry";
import { getFooterDrop } from "@/board/node-frame";
import { getStackDepth } from "@/board/node-geometry";

import type { Point } from "@/board/projection";

/*
 * The bow's own block lived here — nine tests asserting that the apex is not the
 * control point, that it sits between the chord and the bow, and that it lands
 * on the curve. Every one of them was `skipIf(EDGE_STYLE !== "bezier")` and
 * skipping, because the board has drawn orthogonal since Phase 45.
 *
 * They went with `EDGE_STYLE` itself. The block below is the half that was
 * always shape-independent, and it is what a style change would actually have
 * to satisfy.
 */

/**
 * What has to hold for ANY path shape, and therefore what a style change must
 * not break. `buildEdgePath` is the one representation the stroke, the dashes, the
 * apex and the hit test all read, so these are the properties every consumer
 * is entitled to assume.
 */
describe("buildEdgePath", () => {
  const cases: [string, Point, Point][] = [
    ["a forward hop", { x: 0, y: 0 }, { x: 300, y: 0 }],
    ["a drop to a lower row", { x: 0, y: 0 }, { x: 300, y: -168 }],
    ["a backward edge", { x: 400, y: 0 }, { x: 0, y: 40 }],
  ];

  it.each(cases)("starts and ends on its ports — %s", (_name, start, end) => {
    const path = buildEdgePath(start, end);

    expect(path[0]).toEqual(start);
    expect(path[path.length - 1]).toEqual(end);
  });

  /*
   * The apex is what every badge, the panel and the hover anchor to. If it drifts
   * off the line, all three point at empty board.
   */
  it.each(cases)("puts the apex ON the drawn line — %s", (_name, start, end) => {
    expect(getDistanceToEdge(start, end, getEdgeApexPoint(start, end))).toBeLessThan(0.5);
  });

  it.each(cases)("finds every vertex to be on the line — %s", (_name, start, end) => {
    buildEdgePath(start, end).forEach((vertex) => {
      expect(getDistanceToEdge(start, end, vertex)).toBeLessThan(0.5);
    });
  });

  // Slot 0 is the apex itself, which is what keeps a lone badge where a lone
  // badge has always sat regardless of how many join it.
  it("anchors the badge row at the apex", () => {
    const [start, end] = [
      { x: 0, y: 0 },
      { x: 300, y: -168 },
    ];

    expect(getEdgeBadgeCentre(start, end, 0)).toEqual(getEdgeApexPoint(start, end));
  });
});

/**
 * The apex, the badge row, the hover anchor and the hit test all walk a path —
 * and it has to be the path the renderer strokes.
 *
 * They took `(start, end)` and nothing else, so every one of them walked the
 * pre-anchor shape: out of the right, in through the left. On an edge that
 * leaves a card's TOP that is a different line, and the badges anchored to it
 * float clear of the edge they belong to. Measured on `checkout.fan-out`'s
 * `orders-ledger`: **143 world units**, further than a card is tall.
 */
describe("reading an edge that is not drawn left to right", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 300, y: -300 };
  const sides = { fromSide: "top", toSide: "right" } as const;

  it("puts the apex on the line the sides actually describe", () => {
    expect(getDistanceToEdge(start, end, getEdgeApexPoint(start, end, sides), sides)).toBeLessThan(
      0.5,
    );
  });

  it("anchors the badge row there too", () => {
    expect(getEdgeBadgeCentre(start, end, 0, sides)).toEqual(getEdgeApexPoint(start, end, sides));
  });

  /*
   * And the sides are what make the difference — the guard against this fix
   * being a no-op that keeps passing. Without them the apex is somewhere else
   * entirely, which is exactly what was on the board.
   */
  it("is a different point from the one the default shape gives", () => {
    const drifted = getEdgeApexPoint(start, end);
    const onLine = getEdgeApexPoint(start, end, sides);

    expect(Math.hypot(drifted.x - onLine.x, drifted.y - onLine.y)).toBeGreaterThan(
      EDGE_BADGE_RADIUS,
    );
  });
});

/**
 * Which way a path runs where something was dropped on it.
 *
 * World +y is UP, which is the axis this codebase has now got wrong twice — so
 * the vertical cases are spelled out rather than inferred from the horizontal
 * ones.
 */
describe("getFlowThrough", () => {
  const down = [
    { x: 0, y: 200 },
    { x: 0, y: -200 },
  ];
  const right = [
    { x: -200, y: 0 },
    { x: 200, y: 0 },
  ];

  it("enters the top of something on a downward run", () => {
    expect(getFlowThrough(down, { x: 0, y: 0 })).toEqual({ enters: "top", leaves: "bottom" });
  });

  it("enters the bottom of something on an upward run", () => {
    expect(getFlowThrough([...down].reverse(), { x: 0, y: 0 })).toEqual({
      enters: "bottom",
      leaves: "top",
    });
  });

  it("enters the left of something on a rightward run", () => {
    expect(getFlowThrough(right, { x: 0, y: 0 })).toEqual({ enters: "left", leaves: "right" });
  });

  it("takes the nearest run, measured to the segment and not to its corners", () => {
    // An L: a long horizontal arm then a long vertical one. A point beside the
    // middle of the vertical arm is FURTHER from either corner than from the
    // arm itself, so a corner-based test would answer with the wrong one.
    const bend = [
      { x: -400, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: -400 },
    ];

    expect(getFlowThrough(bend, { x: 20, y: -300 })).toEqual({ enters: "top", leaves: "bottom" });
    expect(getFlowThrough(bend, { x: -300, y: 20 })).toEqual({ enters: "left", leaves: "right" });
  });

  it("prefers a run it is beside to one whose corner is closer", () => {
    /*
     * The case that tells the two apart, and the L above cannot. A path that
     * doubles back brings a FAR segment's corner near a point that is sitting
     * right on top of a near segment's middle: measuring to corners picks the
     * doubled-back arm, measuring to the segment picks the arm underfoot.
     *
     * Concretely — the point is 10 units above the long horizontal, and 92 from
     * the corner where the vertical return begins, while that horizontal's own
     * corners are 500 away.
     */
    const doubledBack = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 100 },
      { x: 480, y: 100 },
      { x: 480, y: 900 },
    ];

    expect(getFlowThrough(doubledBack, { x: 500, y: 10 })).toEqual({
      enters: "left",
      leaves: "right",
    });
  });

  it("says nothing about a path that goes nowhere", () => {
    expect(getFlowThrough([{ x: 0, y: 0 }], { x: 0, y: 0 })).toBeUndefined();
    expect(
      getFlowThrough(
        [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
        { x: 0, y: 0 },
      ),
    ).toBeUndefined();
  });
});

/**
 * The badges after the first run back toward the source. The target end already holds the
 * arrowhead, which nothing may cover.
 */
describe("the badge row on an edge", () => {
  const getDistance = (one: Point, other: Point): number =>
    Math.hypot(one.x - other.x, one.y - other.y);

  it("puts the second badge nearer the source than the first", () => {
    const start = { x: 0, y: 0 };
    const end = { x: 400, y: 0 };

    const first = getEdgeBadgeCentre(start, end, 0);
    const second = getEdgeBadgeCentre(start, end, 1);

    expect(getDistance(second, start)).toBeLessThan(getDistance(first, start));
  });

  /*
   * The shortest edge in the corpus that carries two badges: a finding and the async disc. The
   * row ran forward until this test, and the async disc sat on the arrowhead.
   */
  it("keeps both badges clear of the arrowhead on the timeline's fan-out edge", () => {
    const scenario = SCENARIOS.get("timeline.fan-out");
    if (!scenario) throw new Error("the corpus lost timeline.fan-out");
    const design = buildScenarioStarterDesign(scenario);
    const attachment = buildEdgeAttachments(design, COMPONENT_REGISTRY).get("fanout-delivery");
    if (!attachment) throw new Error("the starter lost the fanout-delivery edge");

    const clearances = [0, 1].map(
      (slot) =>
        getDistance(
          getEdgeBadgeCentre(attachment.from, attachment.to, slot, attachment),
          attachment.to,
        ) - EDGE_BADGE_RADIUS,
    );

    expect(Math.min(...clearances)).toBeGreaterThan(ARROWHEAD_SIZE);
  });
});

describe("the apex of an edge from a bottom side to a top side", () => {
  const attachment = {
    from: { x: 0, y: -96 },
    to: { x: 0, y: -192 },
    fromSide: "bottom",
    toSide: "top",
  } as const;

  it("is the middle of the line between the card's drawn bottom and the crest's top", () => {
    const { from, to } = attachment;

    // The line runs from -96 to -192 and the crest rises to -176, so the eye sees -96 to -176.
    expect(getEdgeApexPoint(from, to, attachment).y).toBeCloseTo(-136);
    expect(getEdgeBadgeCentre(from, to, 0, attachment)).toEqual(
      getEdgeApexPoint(from, to, attachment),
    );
  });

  it("starts the line the eye sees below the replica stack behind the card", () => {
    const stacked = { ...attachment, fromStackUnits: getStackDepth(12) };

    // Twelve replicas draw three cards behind, 4 apart, so the eye sees -108 to -176.
    expect(getEdgeApexPoint(stacked.from, stacked.to, stacked).y).toBeCloseTo(-142);
  });

  it("counts the line beside a stack on a right side, where the stack reads as depth", () => {
    const across = {
      from: { x: 96, y: 0 },
      to: { x: 288, y: 0 },
      fromSide: "right",
      toSide: "left",
      fromStackUnits: getStackDepth(12),
    } as const;

    expect(getEdgeApexPoint(across.from, across.to, across).x).toBeCloseTo(192);
  });

  it("reads the declared replicas for a node the solve has not reached", () => {
    const scenario = SCENARIOS.get("region.split");
    if (!scenario) throw new Error("fixture: region.split is not in the corpus");
    const design = buildScenarioStarterDesign(scenario);
    const drawn = toDrawnAttachments(
      design,
      buildEdgeAttachments(design, COMPONENT_REGISTRY),
      () => 0,
      new Map(),
    );

    // Orders API runs twelve replicas, and Session cache two.
    expect(drawn.get("api-sessions")?.fromStackUnits).toBe(getStackDepth(12));
    expect(drawn.get("api-sessions")?.toStackUnits).toBe(getStackDepth(2));
  });

  it("reads the stack from the replicas each node ran, which autoscaling grows", () => {
    const scenario = SCENARIOS.get("ingest.write-path");
    if (!scenario) throw new Error("fixture: ingest.write-path is not in the corpus");
    const design = buildScenarioStarterDesign(scenario);
    const solution = solve(
      { design, workload: scenario.workload, registryVersion: "stack", trafficFactor: 8.75 },
      { components: COMPONENT_REGISTRY },
    );
    const solvedReplicaCounts = buildSolvedReplicaCounts(solution.nodes);
    const declared = design.nodes.find((node) => node.id === "gateway")?.replicas ?? 1;
    const solved = solvedReplicaCounts.get("gateway") ?? declared;
    const drawn = toDrawnAttachments(
      design,
      buildEdgeAttachments(design, COMPONENT_REGISTRY),
      () => 0,
      solvedReplicaCounts,
    );

    expect(getStackDepth(solved)).not.toBe(getStackDepth(declared));
    expect(drawn.get("gateway-ingest")?.fromStackUnits).toBe(getStackDepth(solved));
  });

  it("trims no stack that an open footer already reaches past", () => {
    const open = toDrawnAttachment(attachment, getFooterDrop(1), 0, {
      from: getStackDepth(12),
      to: 0,
    });

    // The footer's foot at -120 is below the stack's bottom at -108, so the eye sees -120 to -176.
    expect(getEdgeApexPoint(open.from, open.to, open).y).toBeCloseTo(-148);
  });

  it("moves to the middle of the line below the footer when the footer opens", () => {
    const open = toDrawnAttachment(attachment, getFooterDrop(1), 0);

    // The footer's foot is at -120, so the eye sees -120 to -176.
    expect(getEdgeApexPoint(open.from, open.to, open).y).toBeCloseTo(-148);
  });
});
