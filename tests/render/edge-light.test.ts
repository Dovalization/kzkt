/** @vitest-environment jsdom */
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { renderEdges } from "@/render/edge-layer";
import { buildRenderableNodes } from "@/render/graph-layer";
import { forgetThemeColours } from "@/render/theme";

import type { Graphics } from "pixi.js";

type RecordedCall = [method: string, ...args: unknown[]];

/** Every call the layer makes on its graphics, in order, so two drawings can be compared whole. */
const recordGraphics = () => {
  const calls: RecordedCall[] = [];
  const graphics = new Proxy(
    {},
    {
      get:
        (_target, method) =>
        (...args: unknown[]) => {
          calls.push([String(method), ...args]);
          return graphics;
        },
    },
  ) as Graphics;
  return { calls, graphics };
};

beforeEach(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation(() => {
    const style = document.createElement("div").style;
    style.getPropertyValue = () => "#000000";
    return style;
  });
  forgetThemeColours();
});

const scenario = SCENARIOS.get("checkout.fan-out");
if (!scenario) throw new Error("fixture: checkout.fan-out is not in the corpus");
const design = buildScenarioStarterDesign(scenario);
const solution = solve(
  { design, workload: scenario.workload, registryVersion: "light", trafficFactor: 1 },
  { components: COMPONENT_REGISTRY },
);
const byId = new Map(
  buildRenderableNodes(design, COMPONENT_REGISTRY, solution).map((node) => [node.id, node]),
);
const projector = buildProjector(DEFAULT_CAMERA, { width: 1440, height: 900 });

const drawEdges = (getEdgeLight?: (edgeId: string) => number): RecordedCall[] => {
  const { calls, graphics } = recordGraphics();
  renderEdges(
    graphics,
    projector,
    design,
    byId,
    new Set(),
    new Map(),
    new Map(),
    new Set(),
    new Set(),
    undefined,
    undefined,
    () => 0,
    new Map(),
    solution,
    undefined,
    getEdgeLight,
  );
  return calls;
};

const readStrokes = (calls: readonly RecordedCall[]) =>
  calls
    .filter(([method]) => method === "stroke")
    .map(([, style]) => style as { alpha?: number; cap?: string });

describe("renderEdges under a light", () => {
  it("draws a dim edge as short dashes instead of a solid line", () => {
    const lit = readStrokes(drawEdges(() => 1));
    const dim = readStrokes(drawEdges(() => 0));

    expect(lit.filter((stroke) => stroke.cap === "butt")).toHaveLength(0);
    expect(dim.filter((stroke) => stroke.cap === "butt").length).toBeGreaterThan(lit.length);
  });

  it("keeps a dim edge faint rather than gone", () => {
    const dimAlphas = readStrokes(drawEdges(() => 0)).map((stroke) => stroke.alpha ?? 1);

    expect(Math.max(...dimAlphas)).toBeLessThan(1);
    expect(Math.max(...dimAlphas)).toBeGreaterThan(0);
  });

  it("dims only the edges that the light leaves dark", () => {
    const firstEdgeId = design.edges[0]?.id;
    const oneDim = readStrokes(drawEdges((edgeId) => (edgeId === firstEdgeId ? 0 : 1)));
    const allDim = readStrokes(drawEdges(() => 0));
    const dashesOf = (strokes: ReturnType<typeof readStrokes>) =>
      strokes.filter((stroke) => stroke.cap === "butt").length;

    expect(dashesOf(oneDim)).toBeGreaterThan(0);
    expect(dashesOf(oneDim)).toBeLessThan(dashesOf(allDim));
  });
});
