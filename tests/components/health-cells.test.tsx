import { act, render, screen, waitFor, within } from "@testing-library/react";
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
 * The cells of a node once their answers land (ADR-052): the rows of Resilience, and the compact
 * card. With no `Worker` every solve is inline, so the cells are settled from the first render.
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

    expect(cellOf("now", "compact")).toHaveAccessibleName("Healthy, 10% utilisation");
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: concurrency limit at 4.25×");
    expect(cellOf("dies")).toHaveAccessibleName(/^If this dies: \d+ nodes? go(es)? down$/);
  });

  it("keep three live regions in the node panel, under every form of its header", () => {
    render(
      <CanvasProviders scene={scene}>
        <NodePanelProbe nodeId="orders" />
      </CanvasProviders>,
    );

    expect(document.querySelectorAll("[role=status]")).toHaveLength(3);
  });

  it("show the status, the headroom and the count in the compact card", () => {
    selectNode("orders");

    expect(cellOf("now", "compact")).toHaveAccessibleName(/^Healthy, /);
    expect(within(cellOf("headroom", "compact")).getByText("4.25×")).toBeInTheDocument();
    expect(within(cellOf("dies", "compact")).getByText(/^\d+$/)).toBeInTheDocument();
  });

  it("show ≥16× past the top rung, and say it in words to a screen reader", () => {
    selectNode("records");

    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: no limit up to 16×");
    expect(cellOf("headroom")).toHaveTextContent("no limit up to 16×");
    expect(within(cellOf("headroom", "compact")).getByText("≥16×")).toBeInTheDocument();
  });

  it("say that no limit was reached, not that nothing failed, on a node that fails because of another", () => {
    const withLedgerDown = starter.nodes.map((node) =>
      node.id === "ledger" ? { ...node, replicas: 0 } : node,
    );
    const ledgerDown: CanvasScene = {
      name: "design",
      design: { ...scene.design, design: { ...starter, nodes: withLedgerDown } },
    };
    render(
      <CanvasProviders scene={ledgerDown}>
        <NodePanelProbe nodeId="history" />
      </CanvasProviders>,
    );
    const resilience = within(
      document.querySelector<HTMLElement>("[data-slot=resilience]") ?? document.body,
    );
    const status = within(
      document.querySelector<HTMLElement>("[data-slot=status-section]") ?? document.body,
    );
    const now = status.getAllByRole("button")[0];
    const headroom = resilience
      .getAllByRole("button")
      .find((each) => each.dataset.cell === "headroom");

    expect(now).toHaveAccessibleName(/^Failing, /);
    expect(headroom).toHaveAccessibleName("If traffic grows: no limit up to 16×");
    expect(headroom).not.toHaveTextContent(/fail/i);
  });
});

describe("the panels past the ends of the ladder", () => {
  it("give the traffic at the top rung, and say how far it was tested", async () => {
    selectNode("records");
    const panel = await openPanel(cellOf("headroom"));

    expect(await findPanel()).toHaveTextContent(/^Headroom ≥16×/);
    expect(panel.getByText("Traffic").nextSibling).toHaveTextContent(/^[\d.]+k? rps$/);
    expect(panel.queryByText("Holds at")).not.toBeInTheDocument();
    expect(panel.getByText("Tested up to 16× and it reached no limit.")).toBeInTheDocument();
  });

  it("say in one line that a node with no replicas has no utilisation to show", async () => {
    selectNode("records");
    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 0 }, "test");
    });
    const panel = await openPanel(cellOf("now", "compact"));

    expect(await findPanel()).toHaveTextContent(/^Down/);
    expect(
      panel.getByText("It answers no requests, so there is no utilisation to show."),
    ).toBeInTheDocument();
    expect(panel.queryByText("Utilisation")).not.toBeInTheDocument();
  });

  it("show a dash for the utilisation of a node that answers nothing, and name why", () => {
    selectNode("records");
    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 0 }, "test");
    });

    expect(within(cellOf("now", "compact")).getByText("—")).toBeInTheDocument();
    expect(cellOf("now", "compact")).toHaveAccessibleName("Down, no utilisation to show");
    expect(within(cellOf("now", "compact")).getByText("—")).toBeInTheDocument();
  });

  it("say in one line that a node that is down has no headroom to measure", async () => {
    selectNode("records");
    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 0 }, "test");
    });
    const panel = await openPanel(cellOf("headroom", "compact"));

    expect(await findPanel()).toHaveTextContent(/^No headroom/);
    expect(
      panel.getByText("It answers no requests, so there is no headroom to measure."),
    ).toBeInTheDocument();
    expect(panel.queryByText("What happens")).not.toBeInTheDocument();
    expect(panel.queryByText("Holds at")).not.toBeInTheDocument();

    // The cell gives no factor, as the status gives no utilisation, and its name keeps the cause.
    // A node that is down has no Resilience section.
    expect(within(cellOf("headroom", "compact")).getByText("—")).toBeInTheDocument();
    expect(within(cellOf("headroom", "compact")).queryByText("≤1×")).not.toBeInTheDocument();
    expect(cellOf("headroom", "compact")).toHaveAccessibleName(
      "Headroom, nothing to measure, no replicas running",
    );
    expect(screen.queryByText("If traffic grows")).not.toBeInTheDocument();
  });
});

describe("what breaks if this dies", () => {
  it("takes the callers of an autoscaled node with it, because its scaler stops too", async () => {
    expect(starter.nodes.find((node) => node.id === "orders")?.autoscale).toBeDefined();

    selectNode("orders");
    const panel = await openPanel(cellOf("dies"));

    expect(cellOf("dies")).toHaveTextContent(/^If this dies7 nodes go down$/);
    expect(panel.getByText("Shoppers")).toBeInTheDocument();
    expect(panel.getByText("Load balancer")).toBeInTheDocument();
    // Seven go down. The worst five are named, and the rest are counted.
    expect(await findPanel()).toHaveTextContent(/^If this dies, 7 nodes go down/);
    expect(panel.getByText("and 2 more")).toBeInTheDocument();
    expect(panel.queryByText("Receipt mailer")).not.toBeInTheDocument();
    expect(panel.getByText("Whole design")).toBeInTheDocument();
    expect(panel.getByText("Errors")).toBeInTheDocument();
  });

  it("still takes the callers of a fixed fleet with it", async () => {
    expect(starter.nodes.find((node) => node.id === "records")?.autoscale).toBeUndefined();

    selectNode("records");
    const panel = await openPanel(cellOf("dies"));

    expect(panel.getByText("Checkout API")).toBeInTheDocument();
  });

  it("says nothing else goes down in words, and never shows a 0", () => {
    selectNode("mailer");

    expect(cellOf("dies")).toHaveTextContent(/^If this diesnothing else goes down$/);
    expect(cellOf("dies")).toHaveAccessibleName("If this dies: nothing else goes down");
    expect(within(cellOf("dies", "compact")).getByText("—")).toBeInTheDocument();
    expect(cellOf("dies", "compact")).toHaveAccessibleName("If this dies, nothing else goes down");
    [cellOf("dies"), cellOf("dies", "compact")].forEach((cell) => {
      expect(cell.textContent).not.toMatch(/\b0\b/);
    });
  });

  it("shows a muted dash for a node with no capacity to lose", () => {
    selectNode("client");

    // A node with no capacity has no Resilience section, so the compact card alone says it.
    expect(within(cellOf("dies", "compact")).getByText("—")).toHaveClass(
      "text-muted-foreground-subtle",
    );
    expect(cellOf("dies", "compact")).toHaveAccessibleName(/^If this dies: not checked/);
  });

  it.each([
    ["orders", true],
    ["client", false],
  ])("are in the Resilience section of the node panel of %s: %s", (nodeId, hasResilience) => {
    render(
      <CanvasProviders scene={scene}>
        <NodePanelProbe nodeId={nodeId} />
      </CanvasProviders>,
    );

    expect(document.querySelector("[data-slot=resilience]") !== null).toBe(hasResilience);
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

    const panel = await findPanel();
    expect(panel).toHaveTextContent(/^Headroom 4\.25×/);
    expect(within(panel).getByText("concurrency limit")).toBeInTheDocument();
  });

  it("are each cell's description, so a focus reads the name and then the detail", () => {
    selectNode("orders");

    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: concurrency limit at 4.25×");
    expect(cellOf("headroom")).toHaveAccessibleDescription(
      /Holds at\s*4×\s*What happens\s*concurrency limit/,
    );
    expect(cellOf("dies")).toHaveAccessibleDescription(/Shoppers.*Whole design/);
  });

  it("say in the Now panel the utilisation and what the status means, with no rows of thresholds", async () => {
    selectNode("orders");
    const panel = await openPanel(cellOf("now", "compact"));

    expect(await findPanel()).toHaveTextContent(/^Healthy/);
    expect(panel.getByText("Utilisation")).toBeInTheDocument();
    expect(panel.getByText("Inside every limit it declares.")).toBeInTheDocument();
    expect(panel.queryByText("Sheds above")).not.toBeInTheDocument();
    expect(panel.queryByText("Saturates at")).not.toBeInTheDocument();
  });

  it("say what the finished rungs prove and the traffic that reaches the limit", async () => {
    selectNode("orders");
    const panel = await openPanel(cellOf("headroom"));

    expect(panel.getByText("Holds at").nextSibling).toHaveTextContent("4×");
    expect(panel.getByText("What happens").nextSibling).toHaveTextContent("concurrency limit");
    expect(panel.getByText("Traffic").nextSibling).toHaveTextContent(/ rps$/);
    expect(
      panel.getByText(/^The concurrency limit is reached first, at \d+% utilisation\.$/),
    ).toBeInTheDocument();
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

    expect(panel.getByText("Traffic").nextSibling).toHaveTextContent(`${reaching} rps`);
  });
});
