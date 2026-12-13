/**
 * @vitest-environment jsdom
 *
 * The card reads its colours from the stylesheet, which needs a document.
 */
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  status: "healthy",
  latencyP99BreakdownMs: { serviceMs: 60, queueingMs: 0, callWaitMs: 20 },
  ...over,
});

const component = COMPONENT_REGISTRY.get("app-server");

/** The colours of every circle stroked as a ring, which is how the crest's ring is drawn. */
const ringColoursFor = (nodeState: NodeState, tier: DetailTier): unknown[] => {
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
    selected: false,
    isStepperShown: false,
    finding: undefined,
    tier,
  });
  return calls
    .filter((call, index) => call.method === "stroke" && calls[index - 1]?.method === "circle")
    .map((call) => (call.args[0] as { color?: unknown }).color);
};

const TIERS: DetailTier[] = ["shape", "reading", "detail"];

describe("the ring on a card's crest", () => {
  it.each(TIERS)(
    "is drawn in the status colour at the %s tier, when the replicas row writes the status",
    (tier) => {
      const ring = getThemeColour(STATUS_COLOUR.queueing);

      expect(ringColoursFor(state({ status: "queueing" }), tier)).toEqual([ring]);
    },
  );

  it.each(TIERS)("is drawn in the failing colour at the %s tier for a failing node", (tier) => {
    const ring = getThemeColour(STATUS_COLOUR.saturated);
    const failing = state({ errorRate: 0.5 });

    expect(
      ringColoursFor(failing, tier).filter((colour) => colour === ring).length,
    ).toBeGreaterThan(0);
  });

  it.each(TIERS)(
    "is not drawn at the %s tier when the usage row writes the status, or the node is healthy",
    (tier) => {
      expect(ringColoursFor(state({ status: "shedding", utilisation: 1.1 }), tier)).toEqual([]);
      expect(ringColoursFor(state({ status: "saturated", utilisation: 1.2 }), tier)).toEqual([]);
      expect(ringColoursFor(state({}), tier)).toEqual([]);
    },
  );
});
