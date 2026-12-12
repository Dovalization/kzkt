import { render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficBar } from "@/components/canvas/traffic-bar";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

const NO_TRAFFIC_TITLE = "No traffic reaches a server yet";

const buildStarterScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

/** A design that is only its entry node, so no traffic reaches a server. */
const buildEntryOnlyScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  const starter = buildScenarioStarterDesign(scenario);
  const [entryNode] = starter.nodes;
  if (!entryNode) throw new Error("the starter should hold an entry node");

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...starter, nodes: [entryNode], edges: [], scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

describe("the figures of the traffic bar, with no traffic on a server", () => {
  it("explains each dash on hover", () => {
    render(
      <CanvasProviders scene={buildEntryOnlyScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    const titled = screen.getAllByTitle(NO_TRAFFIC_TITLE).map((element) => element.textContent);

    expect(titled).toHaveLength(3);
    expect(titled[0]).toContain("p50 —");
    expect(titled[1]).toContain("p99 —");
    expect(titled[2]).toContain("— errors");
  });

  it("names no request class, since none is slower than another", () => {
    render(
      <CanvasProviders scene={buildEntryOnlyScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.queryByTitle("The request class with the slowest p99")).toBeNull();
  });
});

describe("the headline latency, with two request classes", () => {
  it("says the class it names is the slowest one", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByTitle("The request class with the slowest p99").textContent).toMatch(
      /^Slowest: \S/,
    );
  });
});

describe("the errors figure, with traffic on a server", () => {
  it("says on hover that it includes each component's base error rate", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    const errors = screen.getByText(/errors$/).closest("[title]");

    expect(errors?.getAttribute("title")).toMatch(/base error rate of each component/);
  });
});

const ANSWERED_TITLE = "The share of requests that are answered at this traffic";

/** The starter with 16 times its traffic, which is past what its first store can answer. */
const buildOverloadedScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: { ...scenario.workload, rps: scenario.workload.rps * 16 },
    },
  };
};

describe("the share answered, beside the latency", () => {
  it("says what share of the requests is answered once the system refuses some", () => {
    render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByTitle(ANSWERED_TITLE).textContent).toBe("of the 28% answered");
    expect(screen.getByText(/72% errors/)).toBeTruthy();
  });

  it("gives only the p99, the figure the share qualifies, while some requests are refused", () => {
    render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByText(/^p99 \S+ ?$/)).toBeTruthy();
    expect(screen.queryByText(/^p50/)).toBeNull();
  });

  it("gives the p50 and the p99 both while the errors are below the floor", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByText(/^p50/)).toBeTruthy();
    expect(screen.getByText(/^p99/)).toBeTruthy();
  });

  it("says nothing about it while the errors are below the floor", () => {
    const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
    if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);
    const calmScene: CanvasScene = {
      name: "design",
      design: {
        id: "design-id",
        design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
        workload: scenario.workload,
      },
    };

    render(
      <CanvasProviders scene={calmScene}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.queryByTitle(ANSWERED_TITLE)).toBeNull();
  });
});
