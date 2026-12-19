/**
 * @vitest-environment jsdom
 */

import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { CanvasTextMetrics, Container } from "pixi.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { renderLabels } from "@/render/node-labels";
import { forgetThemeColours, getThemeColour, PALETTE } from "@/render/theme";
import { STATUS_COLOUR } from "@/shared/lib/colours";

import type { RenderableNode } from "@/render/graph-layer";
import type { NodeLabels } from "@/render/node-labels";
import type { NodeState } from "kzkt/simulation/output";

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
  // jsdom has no 2D canvas to measure a name with, and the colours do not depend on the width.
  vi.spyOn(CanvasTextMetrics, "measureText").mockImplementation(
    (text) => ({ width: text.length * 9 }) as CanvasTextMetrics,
  );
});

const buildState = (over: Partial<NodeState>): NodeState => ({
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

const FIRST_FIGURE_ROW = 1;
const SECOND_FIGURE_ROW = 2;

const renderRows = (pool: Map<string, NodeLabels>, nodeState: NodeState) => {
  const node: RenderableNode = {
    id: "api",
    position: { x: 0, y: 0 },
    label: undefined,
    component: COMPONENT_REGISTRY.get("app-server"),
    replicas: 2,
    nominalRps: 6000,
    autoscales: false,
    state: nodeState,
  };
  const container = new Container();
  const projector = buildProjector(DEFAULT_CAMERA, { width: 1600, height: 1000 });

  renderLabels(() => container, pool, projector, [node], "detail");
  return pool.get("api")?.rows ?? [];
};

describe("the colour of a card's status word", () => {
  it.each([
    { status: "saturated", utilisation: 1.2, token: STATUS_COLOUR.saturated },
    { status: "shedding", utilisation: 1.1, token: STATUS_COLOUR.shedding },
  ] as const)(
    "is the status colour for $status, on the label of the usage row and on its figure",
    ({ status, utilisation, token }) => {
      const rows = renderRows(new Map(), buildState({ status, utilisation }));
      const usageRow = rows[FIRST_FIGURE_ROW];

      expect(usageRow?.label.text).toBe(
        status === "saturated" ? "Saturated ≥100%" : "Shedding >95%",
      );
      expect(usageRow?.label.style.fill).toBe(getThemeColour(token));
      expect(usageRow?.value.style.fill).toBe(getThemeColour(token));
    },
  );

  it("leaves the other row labels dim", () => {
    const rows = renderRows(new Map(), buildState({ status: "saturated", utilisation: 1.2 }));

    expect(rows[SECOND_FIGURE_ROW]?.label.style.fill).toBe(PALETTE.labelDim);
    expect(rows[SECOND_FIGURE_ROW]?.value.style.fill).toBe(PALETTE.label);
  });

  it.each([
    {
      name: "pool exhausted",
      nodeState: buildState({ status: "queueing" }),
      token: STATUS_COLOUR.queueing,
    },
    {
      name: "rate limited",
      nodeState: buildState({
        status: "limited",
        rateLimit: { limitRps: 100, conformingRps: 100 },
      }),
      token: STATUS_COLOUR.limited,
    },
    { name: "failing", nodeState: buildState({ errorRate: 0.5 }), token: STATUS_COLOUR.saturated },
  ])("stays the status colour for $name, on the replicas row", ({ nodeState, token }) => {
    const rows = renderRows(new Map(), nodeState);

    expect(rows[0]?.label.style.fill).toBe(getThemeColour(token));
  });

  it("is neutral on a quiet card, and returns to neutral when a saturated card recovers", () => {
    const pool = new Map<string, NodeLabels>();

    renderRows(pool, buildState({ status: "saturated", utilisation: 1.2 }));
    const rows = renderRows(pool, buildState({}));

    expect(rows[0]?.label.style.fill).toBe(PALETTE.label);
    expect(rows[FIRST_FIGURE_ROW]?.label.style.fill).toBe(PALETTE.labelDim);
    expect(rows[FIRST_FIGURE_ROW]?.value.style.fill).toBe(PALETTE.label);
  });
});
