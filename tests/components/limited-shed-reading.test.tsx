import { render, screen } from "@testing-library/react";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useSolution } from "@/components/canvas/solution-provider";
import { formatErrorRate } from "@/shared/lib/format";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

/**
 * A fleet behind its own rate limit: the limit admits 5,000 a second and one replica serves
 * 3,000. The status reading carries what the limit refused, so Shed is what the fleet dropped of
 * what the limit let in.
 */

const components = buildComponentRegistry();

const design: Design = {
  title: "Full behind its limit",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "backend", componentId: "app-server", replicas: 1, rateLimitRps: 5000 },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "backend" }, mode: "sync", fanout: 1 },
  ],
};
const workload = { ...buildDefaultWorkload("client"), rps: 8000 };

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload },
};

function buildPanel(panelDesign: Design) {
  return function Panel() {
    const solution = useSolution();
    const node = panelDesign.nodes.find((each) => each.id === "backend");
    const component = components.get("app-server");
    if (!node || !component) throw new Error("the design should hold the backend");

    return <NodePanel node={node} component={component} state={solution.nodes.backend} />;
  };
}

function Panel() {
  const solution = useSolution();
  const node = design.nodes.find((each) => each.id === "backend");
  const component = components.get("app-server");
  if (!node || !component) throw new Error("the design should hold the backend");

  return <NodePanel node={node} component={component} state={solution.nodes.backend} />;
}

const shedReading = (): string | null =>
  screen.getByText("Shed").closest("div")?.lastElementChild?.textContent ?? null;

describe("the Shed reading of a fleet behind its own rate limit", () => {
  it("is a share of what the limit let in, not of what was offered", () => {
    const state = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components },
    ).nodes.backend;
    const admittedRps = state?.rateLimit?.conformingRps;
    if (!state || admittedRps === undefined) throw new Error("the backend should state a limit");
    const droppedRps = admittedRps - state.throughputRps;
    expect(droppedRps / admittedRps).not.toBeCloseTo(droppedRps / state.offeredRps, 2);

    render(
      <CanvasProviders scene={scene}>
        <Panel />
      </CanvasProviders>,
    );

    expect(shedReading()).toBe(formatErrorRate(droppedRps / admittedRps));
  });
});

describe("the caption under the Shed reading", () => {
  it("says that the share the rate limit refused is not counted in it", () => {
    const limitedDesign: Design = {
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === "backend" ? { ...node, rateLimitRps: 2000 } : node,
      ),
    };
    const state = solve(
      { design: limitedDesign, workload, registryVersion: "test", trafficFactor: 1 },
      { components },
    ).nodes.backend;
    if (state?.status !== "limited") throw new Error("the backend should be limited");
    const LimitedPanel = buildPanel(limitedDesign);

    render(
      <CanvasProviders
        scene={{ ...scene, design: { id: "design-id", design: limitedDesign, workload } }}
      >
        <LimitedPanel />
      </CanvasProviders>,
    );

    expect(
      screen.getByText(
        `Not counted here: the ${formatErrorRate(getRefusedShare(state))} that the rate limit refused.`,
      ),
    ).toBeTruthy();
  });

  it("is absent on a node with no rate limit", () => {
    const unlimitedDesign: Design = {
      ...design,
      nodes: design.nodes.map((node) => ({ ...node, rateLimitRps: undefined })),
    };
    const UnlimitedPanel = buildPanel(unlimitedDesign);

    render(
      <CanvasProviders
        scene={{ ...scene, design: { id: "design-id", design: unlimitedDesign, workload } }}
      >
        <UnlimitedPanel />
      </CanvasProviders>,
    );

    expect(screen.queryByText(/Not counted here/)).toBeNull();
  });
});
