/**
 * @vitest-environment jsdom
 *
 * The card reads its colours from the stylesheet, which needs a document.
 */
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildStatusBadgeGroups } from "@/board/node-badges";
import { getFooterDrop } from "@/board/node-frame";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { renderCard } from "@/render/node-card";
import { forgetThemeColours, getThemeColour } from "@/render/theme";
import { STATUS_COLOUR } from "@/shared/lib/colours";

import type { DetailTier } from "@/board/detail-tier";
import type { RenderableNode } from "@/render/graph-layer";
import type { NodeState } from "kzkt/simulation/output";
import type { Graphics } from "pixi.js";

/** Every token gets a colour of its own, so a stroke names the token it was drawn in. */
const tokenColours = new Map<string, string>();
const toTokenColour = (token: string): string => {
  const known = tokenColours.get(token);
  if (known) return known;
  const colour = `#${(tokenColours.size + 1).toString(16).padStart(6, "0")}`;
  tokenColours.set(token, colour);
  return colour;
};

beforeEach(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    () =>
      ({
        getPropertyValue: (property: string) => toTokenColour(property.replace(/^--/, "")),
      }) as CSSStyleDeclaration,
  );
  forgetThemeColours();
});

interface Call {
  method: string;
  args: unknown[];
}

/** A `Graphics` that records what it was asked to draw, and draws nothing. */
const createRecorder = (): { graphics: Graphics; calls: Call[] } => {
  const calls: Call[] = [];
  const graphics: Graphics = new Proxy({} as Graphics, {
    get:
      (_, method: string) =>
      (...args: unknown[]) => {
        calls.push({ method, args });
        return graphics;
      },
  });
  return { graphics, calls };
};

const state = (over: Partial<NodeState>): NodeState => ({
  offeredRps: 2000,
  throughputRps: 2000,
  utilisation: 0.5,
  backlog: 0,
  latencyP99Ms: 80,
  latencyP50Ms: 20,
  errorRate: 0,
  replicas: 2,
  costUnits: 0,
  loadStatus: "healthy",
  status: "healthy",
  latencyP99BreakdownMs: { serviceMs: 60, queueingMs: 0, callWaitMs: 20 },
  ...over,
});

const component = COMPONENT_REGISTRY.get("app-server");

const drawCard = (
  nodeState: NodeState,
  tier: DetailTier,
  selected = false,
  footerOpening = 0,
): Call[] => {
  const { graphics, calls } = createRecorder();
  const node: RenderableNode = {
    id: "api",
    position: { x: 0, y: 0 },
    label: undefined,
    component,
    replicas: 2,
    nominalRps: 6000,
    autoscales: false,
    state: nodeState,
  };
  const projector = buildProjector(DEFAULT_CAMERA, { width: 1600, height: 1000 });
  renderCard(graphics, projector, node, {
    selected,
    isStepperShown: false,
    finding: undefined,
    tier,
    footerDrop: getFooterDrop(footerOpening),
    footerOpening,
  });
  return calls;
};

/** The colours of every circle stroked as a ring, which is how the crest's ring is drawn. */
const ringColoursFor = (nodeState: NodeState, tier: DetailTier): unknown[] => {
  const calls = drawCard(nodeState, tier);
  return calls
    .filter((call, index) => call.method === "stroke" && calls[index - 1]?.method === "circle")
    .map((call) => (call.args[0] as { color?: unknown }).color);
};

/** The outline is the stroke at the outline's width, 1.7 at this camera, or 2.6 when selected. The crest's arc shares it. */
const outlineColoursFor = (nodeState: NodeState, tier: DetailTier, selected = false): unknown[] => {
  const strokes = drawCard(nodeState, tier, selected)
    .filter((call) => call.method === "stroke")
    .map((call) => call.args[0] as { color?: unknown; width?: number });

  return [
    ...new Set(
      strokes
        .filter((stroke) => stroke.width === (selected ? 2.6 : 1.7))
        .map((stroke) => stroke.color),
    ),
  ];
};

const TIERS: DetailTier[] = ["shape", "reading", "detail"];

interface StatusCase {
  name: string;
  nodeState: NodeState;
  colourToken: (typeof STATUS_COLOUR)[keyof typeof STATUS_COLOUR];
}

const UNHEALTHY_CASES: StatusCase[] = [
  {
    name: "thread pool full",
    nodeState: state({ status: "queueing" }),
    colourToken: STATUS_COLOUR.queueing,
  },
  {
    name: "shedding",
    nodeState: state({ status: "shedding", utilisation: 1.1 }),
    colourToken: STATUS_COLOUR.shedding,
  },
  {
    name: "saturated",
    nodeState: state({ status: "saturated", utilisation: 1.2 }),
    colourToken: STATUS_COLOUR.saturated,
  },
  {
    name: "down",
    nodeState: state({ status: "down", replicas: 0, errorRate: 1 }),
    colourToken: STATUS_COLOUR.down,
  },
  {
    name: "failing",
    nodeState: state({ errorRate: 0.5, status: "failing" }),
    colourToken: STATUS_COLOUR.failing,
  },
];

const QUIET_CASES: { name: string; nodeState: NodeState }[] = [
  { name: "healthy", nodeState: state({}) },
  { name: "idle", nodeState: state({ status: "idle", offeredRps: 0, throughputRps: 0 }) },
];

describe("the ring on a card's crest", () => {
  describe.each(TIERS)("at the %s tier", (tier) => {
    it.each(UNHEALTHY_CASES)("is drawn in the status colour for a $name card", (statusCase) => {
      const ring = getThemeColour(statusCase.colourToken);

      expect(
        ringColoursFor(statusCase.nodeState, tier).filter((colour) => colour === ring),
      ).toHaveLength(1);
    });

    it.each(QUIET_CASES)("is not drawn for a $name card", ({ nodeState }) => {
      expect(ringColoursFor(nodeState, tier)).toEqual([]);
    });
  });
});

describe("the outline of a card", () => {
  describe.each(TIERS)("at the %s tier", (tier) => {
    it.each(UNHEALTHY_CASES)(
      "takes the status colour of a $name card, the ring's colour",
      (statusCase) => {
        expect(outlineColoursFor(statusCase.nodeState, tier)).toEqual([
          getThemeColour(statusCase.colourToken),
        ]);
      },
    );

    it.each(QUIET_CASES)("keeps the plain stroke on a $name card", ({ nodeState }) => {
      expect(outlineColoursFor(nodeState, tier)).toEqual([getThemeColour("canvas-node-stroke")]);
    });

    it("is the selection colour on a selected card, whatever its status", () => {
      expect(outlineColoursFor(state({ status: "down" }), tier, true)).toEqual([
        getThemeColour("canvas-node-selected"),
      ]);
    });
  });

  it("uses one amber for shedding and thread pool full, and one red for failing and saturated", () => {
    const colour = (statusCase: string) =>
      getThemeColour(UNHEALTHY_CASES.find((entry) => entry.name === statusCase)?.colourToken ?? "");

    expect(colour("shedding")).toBe(colour("thread pool full"));
    expect(colour("failing")).toBe(colour("saturated"));
    expect(colour("shedding")).not.toBe(colour("saturated"));
  });
});

describe("the footer", () => {
  const saturated = state({ status: "saturated", utilisation: 1.4 });
  const countCircles = (calls: Call[]) => calls.filter((call) => call.method === "circle").length;
  /** The lowest point the outline reaches on screen, which is the largest y. */
  const outlineFoot = (calls: Call[]) =>
    Math.max(
      ...calls
        .filter((call) => call.method === "moveTo" || call.method === "lineTo")
        .map((call) => call.args[1] as number),
    );

  const badgeCount = buildStatusBadgeGroups(saturated).flatMap((group) => group.badges).length;

  it.each(TIERS)("draws every badge on an open footer and none on a shut one, at %s", (tier) => {
    const open = drawCard(saturated, tier, false, 1);
    const shut = drawCard(saturated, tier, false, 0);

    expect(badgeCount).toBeGreaterThan(0);
    expect(countCircles(open) - countCircles(shut)).toBe(badgeCount);
  });

  it("brings the outline down over an open footer", () => {
    const projector = buildProjector(DEFAULT_CAMERA, { width: 1600, height: 1000 });
    const scale = projector.getScaleAt({ x: 0, y: 0 });
    const open = outlineFoot(drawCard(saturated, "detail", false, 1));
    const shut = outlineFoot(drawCard(saturated, "detail", false, 0));

    expect(open - shut).toBeCloseTo(getFooterDrop(1) * scale, 6);
  });
});
