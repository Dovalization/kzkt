import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { BlastRadius } from "@/components/canvas/inspector/blast-radius";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { NodeInstance } from "kzkt/design/design";

/** "What breaks?" stops the whole fleet, the scaler too (UI-01). */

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

  const written = JSON.stringify(node);

  return (
    <>
      <output aria-label="written">{written}</output>
      <BlastRadius node={node} hasCapacity />
    </>
  );
}

const askWhatBreaks = async (nodeId: string) => {
  render(
    <CanvasProviders scene={scene}>
      <BlastRadiusOf nodeId={nodeId} />
    </CanvasProviders>,
  );
  await userEvent.click(screen.getByRole("button", { name: "What breaks?" }));
};

const takenWithIt = (): HTMLElement => {
  const heading = screen.getByRole("heading", { name: "Takes with it" });
  if (!heading.parentElement) throw new Error("the heading should sit in its list");
  return heading.parentElement;
};

describe("what breaks if this dies", () => {
  it("takes the callers of an autoscaled node with it, because its scaler stops too", async () => {
    const checkoutApi = starter.nodes.find((node) => node.id === "orders");
    expect(checkoutApi?.autoscale).toBeDefined();

    await askWhatBreaks("orders");

    expect(screen.queryByText(/Nothing else is affected/)).not.toBeInTheDocument();
    expect(within(takenWithIt()).getByText("Shoppers")).toBeInTheDocument();
    expect(within(takenWithIt()).getByText("Load balancer")).toBeInTheDocument();
  });

  it("still takes the callers of a fixed fleet with it", async () => {
    const orderRecords = starter.nodes.find((node) => node.id === "records");
    expect(orderRecords?.autoscale).toBeUndefined();

    await askWhatBreaks("records");

    expect(screen.queryByText(/Nothing else is affected/)).not.toBeInTheDocument();
    expect(within(takenWithIt()).getByText("Checkout API")).toBeInTheDocument();
  });

  it("names the p99 as that of the answered requests, and keeps the question as it was", async () => {
    await askWhatBreaks("orders");

    expect(screen.getByText("p99 of the answered")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What breaks?" })).toBeInTheDocument();
  });

  it("does not change the design it asks about", async () => {
    await askWhatBreaks("orders");

    const written = JSON.parse(screen.getByLabelText("written").textContent) as NodeInstance;
    expect(written.replicas).toBe(4);
    expect(written.autoscale).toEqual({ maxReplicas: 40 });
  });
});
