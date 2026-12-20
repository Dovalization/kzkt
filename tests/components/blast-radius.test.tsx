import { render, screen, within } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import {
  BlastRadiusFoot,
  BlastRadiusRow,
  findTakenWithIt,
} from "@/components/canvas/inspector/blast-radius";
import { useBlastRadius } from "@/components/canvas/inspector/use-blast-radius";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { NodeInstance } from "kzkt/design/design";
import type { SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * What breaks if a node stops is the third row of the status block, and answers with no click. It
 * stops the whole fleet, the scaler too (UI-01). The two changes of the system are at the foot.
 */

const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);
const starter = buildScenarioStarterDesign(scenario);

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: starter, workload: scenario.workload },
};

function BlastRadiusOf({ nodeId }: { nodeId: string }) {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === nodeId));
  if (!node) throw new Error(`the starter should hold \`${nodeId}\``);
  const work = useBlastRadius(node.id);

  const written = JSON.stringify(node);

  return (
    <>
      <output aria-label="written">{written}</output>
      <BlastRadiusRow work={work} nodeId={node.id} />
      <BlastRadiusFoot work={work} nodeId={node.id} />
    </>
  );
}

const selectNode = (nodeId: string) => {
  render(
    <CanvasProviders scene={scene}>
      <BlastRadiusOf nodeId={nodeId} />
    </CanvasProviders>,
  );
};

const row = () => within(screen.getByRole("group", { name: "If this dies" }));

describe("what breaks if this dies", () => {
  it("takes the callers of an autoscaled node with it, because its scaler stops too", () => {
    const checkoutApi = starter.nodes.find((node) => node.id === "orders");
    expect(checkoutApi?.autoscale).toBeDefined();

    selectNode("orders");

    expect(row().queryByText("Nothing else breaks")).not.toBeInTheDocument();
    expect(row().getByText(/^takes \d+ with it$/)).toBeInTheDocument();
    expect(row().getByText("Shoppers")).toBeInTheDocument();
    expect(row().getByText("Load balancer")).toBeInTheDocument();
  });

  it("still takes the callers of a fixed fleet with it", () => {
    const orderRecords = starter.nodes.find((node) => node.id === "records");
    expect(orderRecords?.autoscale).toBeUndefined();

    selectNode("records");

    expect(row().queryByText("Nothing else breaks")).not.toBeInTheDocument();
    expect(row().getByText("Checkout API")).toBeInTheDocument();
  });

  it("puts the p99 of the answered requests at the foot, under its own label", () => {
    selectNode("orders");

    expect(row().queryByText("p99 of the answered")).not.toBeInTheDocument();
    expect(screen.getByText("p99 of the answered")).toBeInTheDocument();
    expect(screen.getAllByText("If this dies")).toHaveLength(2);
  });

  it("answers with no click, and offers no button to ask", () => {
    selectNode("orders");

    expect(row().getByText(/^takes \d+ with it$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /what breaks/i })).not.toBeInTheDocument();
  });

  it("says nothing else breaks for a node that takes nothing with it, and has no foot", () => {
    selectNode("mailer");

    expect(row().getByText("Nothing else breaks")).toBeInTheDocument();
    expect(screen.getAllByText("If this dies")).toHaveLength(1);
    expect(screen.queryByText("p99 of the answered")).not.toBeInTheDocument();
  });

  it("shows nothing for a node with no capacity", () => {
    const { container } = render(
      <CanvasProviders scene={scene}>
        <BlastRadiusRow work={{ kind: "none" }} nodeId="client" />
        <BlastRadiusFoot work={{ kind: "none" }} nodeId="client" />
      </CanvasProviders>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("does not change the design it asks about", () => {
    selectNode("orders");

    const written = JSON.parse(screen.getByLabelText("written").textContent) as NodeInstance;
    expect(written.replicas).toBe(4);
    expect(written.autoscale).toEqual({ maxReplicas: 40 });
  });
});

const comparisonWith = (errorRates: Record<string, number>): SolveComparison => ({
  p99Ms: 0,
  errorRate: 0.5,
  availability: -0.5,
  totalRps: 0,
  affected: Object.entries(errorRates).map(([nodeId, errorRate]) => ({ nodeId, errorRate })),
  appeared: [],
  disappeared: [],
});

describe("the nodes that the row names", () => {
  it("lists the worst first, and never the node that died", () => {
    const comparison = comparisonWith({ edge: 0.2, orders: 1, client: 0.9, history: 0.5 });

    expect(findTakenWithIt(comparison, "orders").map((impact) => impact.nodeId)).toEqual([
      "client",
      "history",
      "edge",
    ]);
  });

  it("names three, and counts the rest", () => {
    const work = {
      kind: "answered" as const,
      comparison: comparisonWith({
        client: 0.999,
        edge: 0.9,
        history: 0.8,
        ledger: 0.7,
        notify: 0.6,
        mailer: 0.1,
      }),
    };
    render(
      <CanvasProviders scene={scene}>
        <BlastRadiusRow work={work} nodeId="orders" />
      </CanvasProviders>,
    );

    expect(row().getByText("takes 6 with it")).toBeInTheDocument();
    expect(row().getByText("Shoppers")).toBeInTheDocument();
    expect(row().queryByText("Mailer")).not.toBeInTheDocument();
    expect(row().getByText("and 3 more")).toBeInTheDocument();
  });

  it("has no count line when three or fewer are taken", () => {
    const work = {
      kind: "answered" as const,
      comparison: comparisonWith({ client: 0.999, edge: 0.9, history: 0.8 }),
    };
    render(
      <CanvasProviders scene={scene}>
        <BlastRadiusRow work={work} nodeId="orders" />
      </CanvasProviders>,
    );

    expect(row().getByText("takes 3 with it")).toBeInTheDocument();
    expect(row().queryByText(/more$/)).not.toBeInTheDocument();
  });
});
