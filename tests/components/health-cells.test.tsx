import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { formatRps } from "kzkt/simulation/figure-format";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { components, registryVersion } from "@/components/canvas/registry";

import {
  cellOf,
  HealthCellsProbe,
  NodePanelProbe,
  probeTap,
  statusWord,
} from "./health-cells-probe";
import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

/**
 * The cells of a node once their answers land (ADR-052): the rows of Resilience, and the status
 * word. With no `Worker` every solve is inline, so the cells are settled from the first render.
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
    const panel = document.querySelector<HTMLElement>("[data-slot=health-panel]");
    if (!panel) throw new Error("no panel of a row is open");
    return panel;
  });

const openStatusPanel = async () => {
  await userEvent.click(statusWord());
  return screen.findByRole("dialog", { name: "Status" });
};

const openPanel = async (cell: HTMLElement) => {
  await userEvent.click(cell);
  return within(await findPanel());
};

/** The value of a row of a panel, which stands after its label. */
const readRow = (panel: ReturnType<typeof within>, label: string) =>
  panel.getByText(label).nextSibling;

describe("the three cells", () => {
  it("name each cell with its full words, with no click (O3.3)", () => {
    selectNode("orders");

    expect(statusWord()).toHaveAccessibleName("Healthy, 10% utilisation");
    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: thread pool full at 4.25×");
    expect(cellOf("dies")).toHaveAccessibleName(/^If it goes down: \d+ nodes? go(es)? down$/);
  });

  it("keep three live regions in the node panel, under every form of its header", () => {
    render(
      <CanvasProviders scene={scene}>
        <NodePanelProbe nodeId="orders" />
      </CanvasProviders>,
    );

    expect(document.querySelectorAll("[role=status]")).toHaveLength(3);
  });

  it("show ≥16× past the top rung, and say it in words to a screen reader", () => {
    selectNode("records");

    expect(cellOf("headroom")).toHaveAccessibleName("If traffic grows: no limit up to 16×");
    expect(cellOf("headroom")).toHaveTextContent("no limit up to 16×");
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

    expect(await findPanel()).toHaveTextContent(/^If traffic grows\s*≥16×/);
    expect(readRow(panel, "Traffic now")).toHaveTextContent(/^[\d.]+k? rps$/);
    expect(readRow(panel, "Its limit")).toHaveTextContent("None up to 16×");
    expect(panel.queryByText("Bottleneck")).not.toBeInTheDocument();
    expect(panel.getByText("Tested up to 16× and it reached no limit.")).toBeInTheDocument();
  });

  it("say in one line that a node with no replicas has no utilisation to show", async () => {
    selectNode("records");
    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 0 }, "test");
    });
    const dialog = await openStatusPanel();
    const panel = within(dialog);

    expect(dialog).toHaveTextContent(/^Down/);
    expect(
      panel.getByText("No request gets a response, so there is no utilisation to show."),
    ).toBeInTheDocument();
    expect(panel.queryByText("Utilisation")).not.toBeInTheDocument();
  });

  it("name the utilisation of a node that answers nothing as none to show", () => {
    selectNode("records");
    act(() => {
      probeTap.store
        ?.getState()
        .dispatch({ op: "setReplicas", nodeId: "records", replicas: 0 }, "test");
    });

    expect(statusWord()).toHaveAccessibleName("Down, no utilisation to show");
  });

  it("leave out Resilience on a node that is down, as it has no headroom to measure", () => {
    const withRecordsDown = starter.nodes.map((node) =>
      node.id === "records" ? { ...node, replicas: 0 } : node,
    );
    const recordsDown: CanvasScene = {
      name: "design",
      design: { ...scene.design, design: { ...starter, nodes: withRecordsDown } },
    };
    render(
      <CanvasProviders scene={recordsDown}>
        <NodePanelProbe nodeId="records" />
      </CanvasProviders>,
    );

    expect(screen.getAllByText("Down").length).toBeGreaterThan(0);
    expect(document.querySelector("[data-slot=resilience]")).toBeNull();
  });
});

describe("what breaks if this dies", () => {
  it("takes the callers of an autoscaled node with it, because its scaler stops too", async () => {
    expect(starter.nodes.find((node) => node.id === "orders")?.autoscale).toBeDefined();

    selectNode("orders");
    const panel = await openPanel(cellOf("dies"));

    expect(cellOf("dies")).toHaveTextContent(/^If it goes down7 nodes go down$/);
    expect(panel.getByText("Shoppers")).toBeInTheDocument();
    expect(panel.getByText("Load balancer")).toBeInTheDocument();
    // Seven go down. The worst five are named, and the rest are counted.
    expect(await findPanel()).toHaveTextContent(/^If it goes down\s*7 nodes/);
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

    expect(cellOf("dies")).toHaveTextContent(/^If it goes downnothing else goes down$/);
    expect(cellOf("dies")).toHaveAccessibleName("If it goes down: nothing else goes down");
    expect(cellOf("dies").textContent).not.toMatch(/\b0\b/);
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

describe("the panels of the rows", () => {
  it("open on a keyboard focus, titled with the row's own name", async () => {
    selectNode("orders");
    const user = userEvent.setup();

    while (document.activeElement !== cellOf("headroom")) await user.tab();

    const panel = await findPanel();
    expect(panel).toHaveTextContent(/^If traffic grows\s*4\.25×/);
    expect(within(panel).getByText("Thread pool full")).toBeInTheDocument();
  });

  it("open on a click and stay open when the pointer leaves, since they hold links", async () => {
    selectNode("orders");
    const user = userEvent.setup();

    await user.click(cellOf("dies"));
    await user.unhover(cellOf("dies"));

    expect(await screen.findByRole("dialog", { name: "If it goes down" })).toBeInTheDocument();
    expect(await findPanel()).toHaveTextContent(/^If it goes down/);
  });

  it("say in the Now panel what the status means, with no rows of utilisation or thresholds", async () => {
    selectNode("orders");
    const dialog = await openStatusPanel();
    const panel = within(dialog);

    expect(dialog).toHaveTextContent(/^Healthy/);
    expect(panel.queryByText("Utilisation")).not.toBeInTheDocument();
    expect(panel.getByText("Inside every limit it declares.")).toBeInTheDocument();
    expect(panel.queryByText("Sheds above")).not.toBeInTheDocument();
    expect(panel.queryByText("Saturates at")).not.toBeInTheDocument();
  });

  it("say today's traffic, the traffic of the limit and what gives way", async () => {
    selectNode("orders");
    const panel = await openPanel(cellOf("headroom"));

    expect(readRow(panel, "Traffic now")).toHaveTextContent(/ rps$/);
    expect(readRow(panel, "Its limit")).toHaveTextContent(/ rps$/);
    expect(readRow(panel, "Bottleneck")).toHaveTextContent(/^Thread pool full$/);
    expect(panel.queryByText("Holds at")).not.toBeInTheDocument();
    expect(panel.queryByText("Headroom")).not.toBeInTheDocument();
    expect(
      panel.getByText(/^The thread pool is full first, at \d+% utilisation\.$/),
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

    expect(readRow(panel, "Its limit")).toHaveTextContent(`${reaching} rps`);
  });
});
