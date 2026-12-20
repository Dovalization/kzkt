import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { components, registryVersion } from "@/components/canvas/registry";
import { formatRps } from "@/shared/lib/format";

import { cellOf, HealthCellsProbe, NodePanelProbe, probeTap } from "./health-cells-probe";
import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

/**
 * The health card once its answers land (ADR-052). With no `Worker` every solve is inline, so the
 * card is settled from the first render.
 */

const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);
const starter = buildScenarioStarterDesign(scenario);

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: starter, workload: scenario.workload },
};

const selectNode = (nodeId: string) => {
  render(
    <CanvasProviders scene={scene}>
      <HealthCellsProbe nodeId={nodeId} />
    </CanvasProviders>,
  );
};

const findPanel = () =>
  waitFor(() => {
    const panel = document.querySelector<HTMLElement>("[data-slot=tooltip-content]");
    if (!panel) throw new Error("no hover panel is open");
    return panel;
  });

const openPanel = async (cell: HTMLElement) => {
  await userEvent.hover(cell);
  return within(await findPanel());
};

describe("the three cells", () => {
  it("name each cell with its full words", () => {
    selectNode("orders");

    expect(cellOf("now")).toHaveAccessibleName("Healthy, 10% utilisation");
    expect(cellOf("headroom")).toHaveAccessibleName(
      "Headroom 4.25×, then exhausts its thread pool",
    );
    expect(cellOf("dies")).toHaveAccessibleName(/^If this dies, takes \d+ with it$/);
  });

  it("show the status, the headroom and the count in the compact card", () => {
    selectNode("orders");

    expect(within(cellOf("now", "compact")).getByText("Healthy")).toBeInTheDocument();
    expect(within(cellOf("headroom", "compact")).getByText("4.25×")).toBeInTheDocument();
    expect(within(cellOf("dies", "compact")).getByText(/^\d+$/)).toBeInTheDocument();
  });

  it("show >16× past the top rung, and say it in words to a screen reader", () => {
    selectNode("records");

    expect(cellOf("headroom")).toHaveAccessibleName("Headroom past 16×");
    expect(within(cellOf("headroom")).getByText(">16×")).toBeInTheDocument();
    expect(within(cellOf("headroom", "compact")).getByText(">16×")).toBeInTheDocument();
  });

  it("put the reason under the card only where it names another limit", () => {
    selectNode("orders");

    expect(screen.getByTestId("reason")).toHaveTextContent(
      "exhausts its thread pool · 43% utilisation",
    );
  });
});

describe("what breaks if this dies", () => {
  it("takes the callers of an autoscaled node with it, because its scaler stops too", async () => {
    expect(starter.nodes.find((node) => node.id === "orders")?.autoscale).toBeDefined();

    selectNode("orders");
    const panel = await openPanel(cellOf("dies"));

    expect(within(cellOf("dies")).getByText(/^go(es)? down with it$/)).toBeInTheDocument();
    expect(panel.getByText("Shoppers")).toBeInTheDocument();
    expect(panel.getByText("Load balancer")).toBeInTheDocument();
    expect(panel.getByText("Receipt mailer")).toBeInTheDocument();
    expect(panel.queryByText(/more$/)).not.toBeInTheDocument();
    expect(panel.getByText("p99 of the answered")).toBeInTheDocument();
  });

  it("still takes the callers of a fixed fleet with it", async () => {
    expect(starter.nodes.find((node) => node.id === "records")?.autoscale).toBeUndefined();

    selectNode("records");
    const panel = await openPanel(cellOf("dies"));

    expect(panel.getByText("Checkout API")).toBeInTheDocument();
  });

  it("says nothing else goes down in words, and never shows a 0", () => {
    selectNode("mailer");

    expect(within(cellOf("dies")).getByText("Nothing else goes down")).toBeInTheDocument();
    expect(cellOf("dies")).toHaveAccessibleName("If this dies, nothing else goes down");
    expect(within(cellOf("dies", "compact")).getByText("—")).toBeInTheDocument();
    expect(cellOf("dies", "compact")).toHaveAccessibleName("If this dies, nothing else goes down");
    [cellOf("dies"), cellOf("dies", "compact")].forEach((cell) => {
      expect(cell.textContent).not.toMatch(/\b0\b/);
    });
  });

  it("shows a muted dash for a node with no capacity to lose", () => {
    selectNode("client");

    expect(within(cellOf("dies")).getByText("—")).toHaveClass("text-muted-foreground-subtle");
    expect(cellOf("dies")).toHaveAccessibleName(/^If this dies: not checked/);
  });

  it.each([
    ["orders", true],
    ["client", false],
  ])("are in the node panel of %s: %s", (nodeId, hasCard) => {
    render(
      <CanvasProviders scene={scene}>
        <NodePanelProbe nodeId={nodeId} />
      </CanvasProviders>,
    );

    expect(document.querySelector("[data-slot=health-card]") !== null).toBe(hasCard);
  });

  it("does not change the design it asks about", () => {
    selectNode("orders");

    const orders = probeTap.store?.getState().design.nodes.find((node) => node.id === "orders");
    expect(orders?.replicas).toBe(4);
    expect(orders?.autoscale).toEqual({ maxReplicas: 40 });
  });
});

describe("the hover panels", () => {
  it("open on a keyboard focus as on a hover", async () => {
    selectNode("orders");
    const user = userEvent.setup();

    while (document.activeElement !== cellOf("headroom")) await user.tab();

    expect(await findPanel()).toHaveTextContent("Headroom 4.25×, then exhausts its thread pool");
  });

  it("are each cell's description, so a focus reads the name and then the detail", () => {
    selectNode("orders");

    expect(cellOf("headroom")).toHaveAccessibleName(
      "Headroom 4.25×, then exhausts its thread pool",
    );
    expect(cellOf("headroom")).toHaveAccessibleDescription(/Holds at 4×, not at 4\.25×/);
    expect(cellOf("dies")).toHaveAccessibleDescription(/Shoppers.*p99 of the answered/);
  });

  it("say the threshold note in the Now panel", async () => {
    selectNode("orders");

    expect(
      (await openPanel(cellOf("now"))).getByText("Sheds above 95% utilisation."),
    ).toBeInTheDocument();
  });

  it("say what the finished rungs prove and the traffic that reaches the limit", async () => {
    selectNode("orders");
    const panel = await openPanel(cellOf("headroom"));

    expect(panel.getByText("Holds at 4×, not at 4.25×")).toBeInTheDocument();
    expect(panel.getByText(/ rps reach it at 4\.25×$/)).toBeInTheDocument();
  });

  it("give the traffic the solve at the figure offers, which retries make more than today's times it", async () => {
    const offeredAt = (trafficFactor: number) =>
      solve(
        { design: starter, workload: scenario.workload, trafficFactor, registryVersion },
        { components },
      ).nodes["ledger"]?.offeredRps ?? 0;
    const reaching = formatRps(offeredAt(4.25));
    expect(reaching).not.toBe(formatRps(offeredAt(1) * 4.25));

    selectNode("ledger");
    const panel = await openPanel(cellOf("headroom"));

    expect(panel.getByText(`${reaching} rps reach it at 4.25×`)).toBeInTheDocument();
  });
});
