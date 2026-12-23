import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { Edge } from "kzkt/design/design";

/** Where the second line of an edge's status takes a cause, its panel gives the issues after it. */

const SCENARIO_ID = "checkout.fan-out";

interface EdgeCase {
  edgeId: string;
  trafficFactor: number;
  patch?: Partial<Edge>;
  /** A design of a scenario withholds its findings until they are revealed. */
  isScenario?: boolean;
}

function EdgePanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const state = useSolution().edges[edgeId];
  if (!edge) throw new Error("the design should hold the edge");
  return <EdgePanel edge={edge} state={state} />;
}

const open = ({ edgeId, trafficFactor, patch, isScenario = false }: EdgeCase) => {
  const scenario = buildScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry ${SCENARIO_ID}`);
  const starter = buildScenarioStarterDesign(scenario);
  const design = {
    ...starter,
    scenarioId: isScenario ? SCENARIO_ID : undefined,
    edges: starter.edges.map((edge) => (edge.id === edgeId ? { ...edge, ...patch } : edge)),
  };
  const workload = { ...scenario.workload, rps: scenario.workload.rps * trafficFactor };
  const view = render(
    <CanvasProviders scene={{ name: "design", design: { id: "design-id", design, workload } }}>
      <EdgePanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );
  const section = view.container.querySelector<HTMLElement>("[data-slot=status-section]");
  const wayOut = section?.querySelector<HTMLElement>("[data-slot=status-way-out]");
  const now = section && within(section).getAllByRole("button")[0];
  if (!wayOut || !now) throw new Error("the panel should have a status section");
  return { now, wayOut };
};

const openIssuesLine = async (now: HTMLElement) => {
  await userEvent.click(now);
  const panel = await screen.findByRole("dialog", { name: "Status" });
  return panel.querySelector<HTMLElement>("[data-slot=status-issues]");
};

describe("the panel of an edge's status", () => {
  it("names the issues after the caller that sends nothing, and opens them", async () => {
    const { now, wayOut } = open({ edgeId: "orders-ledger", trafficFactor: 0 });
    expect(wayOut).toHaveTextContent(/sends nothing$/);

    const line = await openIssuesLine(now);
    if (!line) throw new Error("the panel should end with the issues");
    await userEvent.click(within(line).getByRole("button", { name: /^\d+ issues?$/ }));
    expect(await screen.findByRole("dialog", { name: "Issues" })).toBeInTheDocument();
  });

  it("names the issues after the timeout that its calls fail on, as its breaker would open", async () => {
    const { now, wayOut } = open({
      edgeId: "orders-ledger",
      trafficFactor: 1,
      patch: { timeoutMs: 10, circuitBreaker: {} },
    });
    expect(wayOut).toHaveTextContent(/^timed out at 10\s?ms$/);

    const line = await openIssuesLine(now);
    expect(line).toHaveTextContent(/^\d+ issues?$/);
  });

  it("has no line of issues while the second line already names them", async () => {
    const { now, wayOut } = open({ edgeId: "orders-ledger", trafficFactor: 1 });
    expect(wayOut).toHaveTextContent(/^\d+ issues?$/);

    expect(await openIssuesLine(now)).toBeNull();
  });

  it("has no line of issues while a scenario withholds its findings", async () => {
    const { now } = open({ edgeId: "orders-ledger", trafficFactor: 0, isScenario: true });
    expect(await openIssuesLine(now)).toBeNull();
  });
});
