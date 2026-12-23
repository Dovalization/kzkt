import { render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficBar } from "@/components/canvas/traffic-bar";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

const NO_TRAFFIC_TITLE = "No traffic reaches a server yet";

const queryReading = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-reading="${name}"]`);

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
  it("says why each figure is a dash, on the bar", () => {
    render(
      <CanvasProviders scene={buildEntryOnlyScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByText(NO_TRAFFIC_TITLE)).toBeVisible();
    expect(screen.getByText(/^p50/).textContent).toContain("p50 —");
    expect(screen.getByText(/^p99/).textContent).toContain("p99 —");
    expect(screen.getByText(/errors$/).parentElement?.textContent).toContain("— errors");
  });

  it("names no request class, since none is slower than another", () => {
    render(
      <CanvasProviders scene={buildEntryOnlyScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(queryReading("slowest-class")).toBeNull();
  });
});

describe("the headline latency, with two request classes", () => {
  it("says the class it names is the slowest one", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(queryReading("slowest-class")?.textContent).toMatch(/^Slowest: \S/);
  });
});

describe("the errors figure, with traffic on a server", () => {
  it("says on hover that it includes each component's base error rate", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    const errors = screen.getByText(/errors$/).closest("[aria-describedby]");

    expect(errors).toHaveAccessibleDescription(/base error rate of each component/);
  });
});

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

    expect(queryReading("answered")?.textContent).toBe("of the 28% answered");
    expect(screen.getByText("72%")).toBeTruthy();
    expect(screen.getByText(/errors$/)).toBeTruthy();
  });

  it("gives the p50 and the p99 in the same shape as below the floor, with the share after the p99", () => {
    render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByText(/^p50/)).toBeTruthy();
    expect(screen.getByText(/^p99/).textContent).toMatch(/^p99 \S+ of the 28% answered$/);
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

    expect(queryReading("answered")).toBeNull();
  });
});

interface DropWidths {
  p50: number;
  slowestClass: number;
  answeredWords: number;
  errorsWord: number;
  gap: number;
}

const readDropWidths = (container: HTMLElement): DropWidths => {
  const readWidth = (element: Element | null | undefined): number => {
    const match = /@max-\[(\d+)px\]/.exec(element?.getAttribute("class") ?? "");
    if (!match?.[1]) throw new Error(`no container query on ${element?.outerHTML ?? "nothing"}`);
    return Number(match[1]);
  };

  return {
    p50: readWidth(screen.getByText(/^p50/)),
    slowestClass: readWidth(queryReading("slowest-class")),
    answeredWords: readWidth(queryReading("answered")),
    errorsWord: readWidth(screen.getByText(/errors$/)),
    gap: readWidth(container.querySelector("header.traffic-bar > div")),
  };
};

describe("what the bar gives up as it narrows", () => {
  it("gives up the slowest class, then the words of the share, then the p50, then the word errors, then the gap", () => {
    const { container } = render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    const { p50, slowestClass, answeredWords, errorsWord, gap } = readDropWidths(container);

    expect(slowestClass).toBeGreaterThan(answeredWords);
    expect(answeredWords).toBeGreaterThan(p50);
    expect(p50).toBeGreaterThan(errorsWord);
    expect(errorsWord).toBeGreaterThan(gap);
  });

  it("is a container query on the bar itself, so a window that is wide keeps every word", () => {
    const { container } = render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(container.querySelector("header.traffic-bar")?.className).toContain("@container");
    expect(queryReading("answered")?.className).toMatch(/@max-\[\d+px\]:sr-only/);
    expect(screen.getByText(/errors$/).className).toMatch(/@max-\[\d+px\]:sr-only/);
  });

  it("keeps in a note on the readings what it gives up, the class and the share answered", () => {
    render(
      <CanvasProviders scene={buildOverloadedScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(
      screen.getByText(
        /^The request class with the slowest p99 is \S.* The p50 and the p99 are of the 28% of the requests that are answered\.$/,
      ),
    ).toBeTruthy();
  });

  it("puts nothing about a share in that note while no request is refused", () => {
    render(
      <CanvasProviders scene={buildStarterScene()}>
        <TrafficBar />
      </CanvasProviders>,
    );

    expect(screen.getByText(/^The request class with the slowest p99 is \S[^.]*\.$/)).toBeTruthy();
  });
});
