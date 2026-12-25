import { useEffect } from "react";

import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteraction, useInteractionStore } from "@/components/canvas/interaction-provider";

import { NodePanelProbe } from "./health-cells-probe";

import type { NodeInstance } from "kzkt/design/design";

/** The status and its cause, in the panel of a node of a real design under load. */

function SelectedNodes() {
  const selected = useInteraction((state) => state.selection.nodes);
  return <output>{[...selected].join(" ")}</output>;
}

interface NodeCase {
  scenarioId: string;
  nodeId: string;
  trafficFactor: number;
  patch?: Partial<NodeInstance>;
  /** A design of a scenario withholds its findings until they are revealed. */
  isScenario?: boolean;
}

const open = ({ scenarioId, nodeId, trafficFactor, patch, isScenario = false }: NodeCase) => {
  const scenario = buildScenarioRegistry().get(scenarioId);
  if (!scenario) throw new Error(`the corpus should carry ${scenarioId}`);
  const starter = buildScenarioStarterDesign(scenario);
  const design = {
    ...starter,
    scenarioId: isScenario ? scenarioId : undefined,
    nodes: starter.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
  };
  const workload = { ...scenario.workload, rps: scenario.workload.rps * trafficFactor };
  const view = render(
    <CanvasProviders scene={{ name: "design", design: { id: "design-id", design, workload } }}>
      <NodePanelProbe nodeId={nodeId} />
      <SelectedNodes />
    </CanvasProviders>,
  );
  const section = view.container.querySelector<HTMLElement>("[data-slot=status-section]");
  const wayOut = section?.querySelector<HTMLElement>("[data-slot=status-way-out]");
  if (!section || !wayOut) throw new Error("the panel should have a status section");
  return { now: within(section).getAllByRole("button")[0], wayOut };
};

/** No cause: the line names the issues on the node, or says that it has none. */
const NO_CAUSE = /^(no issues|\d+ issues?)$/;

describe("a node whose store refuses", () => {
  const STORE_REFUSES = { scenarioId: "ingest.write-path", nodeId: "ingest", trafficFactor: 4 };

  it("reads Failing, with its errors and the store that they come from", () => {
    const { now, wayOut } = open(STORE_REFUSES);

    expect(now).toHaveAccessibleName("Failing, 52% errors, from Event store");
    expect(now).toHaveTextContent(/^Failing$/);
    expect(wayOut).toHaveTextContent(/^fromEvent store$/);
  });

  it("selects the store on a press of its name", async () => {
    const { wayOut } = open(STORE_REFUSES);

    await userEvent.click(within(wayOut).getByRole("button", { name: "Event store" }));
    expect(screen.getByText("events", { selector: "output" })).toBeInTheDocument();
  });
});

const waitForResilience = async (): Promise<HTMLElement> => {
  const status = await screen.findByRole("button", { name: /^Thread pool full/ });
  const resilience = status.ownerDocument.querySelector<HTMLElement>("[data-slot=resilience]");
  if (!resilience) throw new Error("the node should have a Resilience section");
  return resilience;
};

function SliderAt({ trafficFactor }: { trafficFactor: number }) {
  const interaction = useInteractionStore();
  useEffect(() => {
    interaction.getState().setTrafficFactor(trafficFactor);
  }, [interaction, trafficFactor]);
  return null;
}

describe("the row of more traffic in Resilience", () => {
  it("says that a node past its limit now is at it, and its panel gives the traffic of its limit", async () => {
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should carry checkout.fan-out");
    const design = { ...buildScenarioStarterDesign(scenario), scenarioId: undefined };
    render(
      <CanvasProviders
        scene={{ name: "design", design: { id: "design-id", design, workload: scenario.workload } }}
      >
        <SliderAt trafficFactor={8} />
        <NodePanelProbe nodeId="orders" />
      </CanvasProviders>,
    );
    const resilience = await waitForResilience();

    const row = await within(resilience).findByRole("button", {
      name: "If traffic grows: at its limit now, thread pool full at 4.25×",
    });
    expect(row).toHaveTextContent(/^If traffic growsat its limit now$/);
    await userEvent.click(row);
    const panel = await screen.findByRole("dialog", { name: "If traffic grows" });
    expect(panel).toHaveTextContent(/^If traffic grows\s*at its limit/);
    expect(panel).toHaveTextContent(/Its limit\s*[\d.]+k? rps/);
  });
});

describe("the cause of a loud status", () => {
  it("is the node that a full pool waits on", () => {
    const { now, wayOut } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 8,
    });

    expect(now).toHaveAccessibleName(/^Thread pool full, 64% utilisation, waits on Order ledger$/);
    expect(wayOut).toHaveTextContent(/^waits onOrder ledger$/);
  });

  it("is a sentence in the panel of the status, with the node it waits on as a link", async () => {
    const { now } = open({ scenarioId: "checkout.fan-out", nodeId: "orders", trafficFactor: 8 });
    if (!now) throw new Error("the status should be a button");

    await userEvent.click(now);
    const panel = within(await screen.findByRole("dialog", { name: "Status" }));

    // The rule that explains a full pool says it, as the panel of the status on the board does.
    expect(
      panel.getByText(/so it refuses requests while it still has capacity\./),
    ).toBeInTheDocument();
    const link = panel.getByRole("button", { name: "Order ledger" });
    expect(link.closest("p")).toHaveTextContent(/^Waits on Order ledger$/);
  });

  it("says the status's own sentence while a scenario withholds its findings", async () => {
    const { now } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      // A scenario pins its traffic, so a small pool fills it.
      patch: { replicas: 1, autoscale: { maxReplicas: 1 }, params: { concurrency: 16 } },
      isScenario: true,
    });
    if (!now) throw new Error("the status should be a button");

    await userEvent.click(now);
    const panel = within(await screen.findByRole("dialog", { name: "Status" }));

    expect(
      panel.getByText(
        "Every thread waits on a call, so it refuses requests while it still has capacity.",
      ),
    ).toBeInTheDocument();
  });

  it("is followed in the panel of the status by the node's issues, which open them", async () => {
    const { now, wayOut } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 8,
    });
    if (!now) throw new Error("the status should be a button");
    expect(wayOut).not.toHaveTextContent(/issues?/);

    await userEvent.click(now);
    const panel = await screen.findByRole("dialog", { name: "Status" });
    const line = panel.querySelector<HTMLElement>("[data-slot=status-issues]");
    if (!line) throw new Error("the panel should end its cause with the issues");
    const count = within(line).getByRole("button", { name: /^\d+ issues?$/ });

    await userEvent.click(count);
    expect(await screen.findByRole("dialog", { name: "Issues" })).toBeInTheDocument();
  });

  it("is followed by no issues while a scenario withholds its findings", async () => {
    const { now } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      patch: { replicas: 1, autoscale: { maxReplicas: 1 }, params: { concurrency: 16 } },
      isScenario: true,
    });
    if (!now) throw new Error("the status should be a button");

    await userEvent.click(now);
    const panel = await screen.findByRole("dialog", { name: "Status" });
    expect(panel.querySelector("[data-slot=status-issues]")).toBeNull();
  });

  it("is one hot shard, which names no node", () => {
    const { now, wayOut } = open({
      scenarioId: "feed.read-path",
      nodeId: "posts",
      trafficFactor: 8,
    });

    expect(now).toHaveAccessibleName("Shedding, 99% utilisation, one hot shard is full");
    expect(wayOut).toHaveTextContent(/^one hot shard is full$/);
    expect(within(wayOut).queryByRole("button")).toBeNull();
  });
});

describe("a node with nothing to explain", () => {
  it("has no cause when it is healthy", () => {
    const { now, wayOut } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
    });

    expect(now).toHaveAccessibleName("Healthy, 10% utilisation");
    expect(wayOut).toHaveTextContent(NO_CAUSE);
  });

  it("says the limit when a rate limit refuses", () => {
    const { now, wayOut } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      patch: { rateLimitRps: 1000 },
    });

    expect(now).toHaveAccessibleName("Rate limited, 17% refused");
    expect(wayOut).toHaveTextContent(/^refuses above 1\.0k rps$/);
  });

  it("claims no issues in a scenario, where the issues are withheld", () => {
    const { wayOut } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      isScenario: true,
    });

    expect(wayOut).toBeEmptyDOMElement();
  });
});

describe("a node that fails by itself", () => {
  it("names its own error rate", () => {
    const { now } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      patch: { params: { errorRate: 0.05 } },
    });

    expect(now).toHaveAccessibleName("Failing, 5.0% errors, from its own error rate");
  });
});

describe("the marks beside the figures", () => {
  const marks = (): string[] =>
    screen
      .queryAllByRole("button", { name: /^Why / })
      .map((mark) => mark.getAttribute("aria-label") ?? "");

  it("are only the mark of Cost on a healthy node, which says what a unit is", () => {
    open({ scenarioId: "checkout.fan-out", nodeId: "orders", trafficFactor: 1 });

    expect(marks()).toEqual([expect.stringMatching(/^Why Cost is [\d.]+ units?$/)]);
  });

  it("are only the mark of Cost on a node that answers nothing", () => {
    open({
      scenarioId: "checkout.fan-out",
      nodeId: "records",
      trafficFactor: 1,
      patch: { replicas: 0 },
    });

    expect(marks()).toEqual(["Why Cost is 0 units"]);
  });

  it("say what each replica costs, how many run, and what a unit is", async () => {
    open({ scenarioId: "checkout.fan-out", nodeId: "mailer", trafficFactor: 4 });
    expect(marks()).toEqual(["Why Cost is 6 units"]);

    await userEvent.click(screen.getByRole("button", { name: /^Why Cost/ }));
    const panel = within(await screen.findByRole("dialog", { name: "Cost" }));
    expect(panel.getByText("Each replica").nextSibling).toHaveTextContent(/^1\.2 units$/);
    expect(panel.getByText("Running").nextSibling).toHaveTextContent(/^5 replicas$/);
    expect(panel.getByText("One unit is what one replica of an app server costs.")).toBeVisible();
  });

  const readErrorsPanel = async () => {
    await userEvent.click(screen.getByRole("button", { name: /^Why Errors is/ }));
    return screen.findByRole("dialog", { name: "Errors" });
  };

  it("has the node's own error rate beside the errors of its store, however small", async () => {
    open({ scenarioId: "ingest.write-path", nodeId: "ingest", trafficFactor: 4 });

    const panel = await readErrorsPanel();
    expect(panel).toHaveTextContent(/Fails here0\.05%From Event store52%$/);
  });

  it("says that the shares add up to more only where they do", async () => {
    open({ scenarioId: "feed.read-path", nodeId: "feed", trafficFactor: 8 });

    const panel = await readErrorsPanel();
    expect(panel).toHaveTextContent(/One request can fail in more than one place/);
  });

  it("open on a keyboard focus, with each source of the errors", async () => {
    open({ scenarioId: "feed.read-path", nodeId: "feed", trafficFactor: 8 });

    act(() => {
      screen.getByRole("button", { name: "Why Errors is 19%" }).focus();
    });
    const panel = await screen.findByRole("dialog", { name: "Errors" });
    expect(panel).toHaveTextContent(
      /Refused here, thread pool full1\.9%From Posts9\.9%From Author profiles8\.4%/,
    );
  });
});
