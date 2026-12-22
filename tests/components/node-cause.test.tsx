import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteraction } from "@/components/canvas/interaction-provider";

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
}

const open = ({ scenarioId, nodeId, trafficFactor, patch }: NodeCase) => {
  const scenario = buildScenarioRegistry().get(scenarioId);
  if (!scenario) throw new Error(`the corpus should carry ${scenarioId}`);
  const starter = buildScenarioStarterDesign(scenario);
  const design = {
    ...starter,
    scenarioId: undefined,
    nodes: starter.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
  };
  const workload = { ...scenario.workload, rps: scenario.workload.rps * trafficFactor };
  const view = render(
    <CanvasProviders scene={{ name: "design", design: { id: "design-id", design, workload } }}>
      <NodePanelProbe nodeId={nodeId} />
      <SelectedNodes />
    </CanvasProviders>,
  );
  const card = view.container.querySelector<HTMLElement>("[data-slot=health-card]");
  if (!card) throw new Error("the panel should have a health card");
  const cause = card.querySelector<HTMLElement>("[data-slot=health-cause]");
  return { now: within(card).getAllByRole("button")[0], cause };
};

describe("a node whose store refuses", () => {
  const STORE_REFUSES = { scenarioId: "ingest.write-path", nodeId: "ingest", trafficFactor: 4 };

  it("reads Failing, with its errors and the store that they come from", () => {
    const { now, cause } = open(STORE_REFUSES);

    expect(now).toHaveAccessibleName("Failing, 52% errors, from Event store");
    expect(now).toHaveTextContent(/^Failing52%errors$/);
    expect(cause).toHaveTextContent(/^fromEvent store$/);
  });

  it("selects the store on a press of its name", async () => {
    const { cause } = open(STORE_REFUSES);
    if (!cause) throw new Error("the card should have a cause");

    await userEvent.click(within(cause).getByRole("button", { name: "Event store" }));
    expect(screen.getByText("events", { selector: "output" })).toBeInTheDocument();
  });
});

describe("the cause of a loud status", () => {
  it("is the node that a full pool waits on", () => {
    const { now, cause } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 8,
    });

    expect(now).toHaveAccessibleName(/^Pool exhausted, 64% utilisation, waits on Order ledger$/);
    expect(cause).toHaveTextContent(/^waits onOrder ledger$/);
  });

  it("is one hot shard, which names no node", () => {
    const { now, cause } = open({
      scenarioId: "feed.read-path",
      nodeId: "posts",
      trafficFactor: 8,
    });

    expect(now).toHaveAccessibleName("Shedding, 99% utilisation, one hot shard is full");
    expect(cause && within(cause).queryByRole("button")).toBeNull();
  });
});

describe("a node with nothing to explain", () => {
  it("has no cause when it is healthy", () => {
    const { now, cause } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
    });

    expect(now).toHaveAccessibleName("Healthy, 10% utilisation");
    expect(cause).toBeNull();
  });

  it("has no cause when a rate limit refuses, because its figure says it", () => {
    const { now, cause } = open({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      trafficFactor: 1,
      patch: { rateLimitRps: 1000 },
    });

    expect(now).toHaveAccessibleName("Rate limited, 17% refused");
    expect(cause).toBeNull();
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

  it("are absent on a healthy node", () => {
    open({ scenarioId: "checkout.fan-out", nodeId: "orders", trafficFactor: 1 });

    expect(marks()).toEqual([]);
  });

  it("are absent on a node that answers nothing", () => {
    open({
      scenarioId: "checkout.fan-out",
      nodeId: "records",
      trafficFactor: 1,
      patch: { replicas: 0 },
    });

    expect(marks()).toEqual([]);
  });

  it("say which replicas a grown fleet pays for", async () => {
    open({ scenarioId: "checkout.fan-out", nodeId: "mailer", trafficFactor: 4 });
    expect(marks()).toEqual(["Why Cost is 6 units"]);

    await userEvent.click(screen.getByRole("button", { name: /^Why Cost/ }));
    const panel = within(await screen.findByRole("dialog", { name: "Cost" }));
    expect(panel.getByText("Replicas running").nextSibling).toHaveTextContent("5");
    expect(panel.getByText("Replicas set").nextSibling).toHaveTextContent("3 to 30");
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
      /Refused here, pool full1\.9%From Posts9\.9%From Author profiles8\.4%/,
    );
  });
});
