import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { TrafficControl } from "@/components/canvas/traffic-control";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

const design: Design = {
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "api",
      componentId: "app-server",
      replicas: 1,
      params: { serviceTimeP50Ms: 20 },
    },
  ],
  edges: [
    {
      id: "call",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
      networkMs: 5,
      circuitBreaker: { openShare: 0.4 },
    },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: undefined },
};

function Panels() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "call"));
  const component = components.get("app-server");
  if (!node || !edge || !component) throw new Error("the design should hold both");

  return (
    <>
      <NodePanel node={node} component={component} state={undefined} />
      <EdgePanel edge={edge} state={undefined} />
      <TrafficControl />
      <TrafficStrip />
    </>
  );
}

const typeJunkThenLeave = async (name: string | RegExp, junk: string) => {
  const user = userEvent.setup();
  const field = screen.getByRole("spinbutton", { name });
  await user.click(field);
  await user.keyboard("{Control>}a{/Control}");
  await user.keyboard(junk);
  expect(field).toHaveValue(junk);
  await user.tab();
  return field;
};

describe("a number field puts the figure of the design back in the box when a user leaves it", () => {
  it("in a parameter of a node", async () => {
    render(
      <CanvasProviders scene={scene}>
        <Panels />
      </CanvasProviders>,
    );

    const field = await typeJunkThenLeave("Service time (p50)", "-");

    expect(field).toHaveValue("20");
  });

  it("in the network latency of an edge", async () => {
    render(
      <CanvasProviders scene={scene}>
        <Panels />
      </CanvasProviders>,
    );

    const field = await typeJunkThenLeave("Network", "e");

    expect(field).toHaveValue("5");
  });

  it("in the open share of a circuit breaker", async () => {
    render(
      <CanvasProviders scene={scene}>
        <Panels />
      </CanvasProviders>,
    );

    const field = await typeJunkThenLeave("Circuit breaker, open share", ".");

    expect(field).toHaveValue("40");
  });

  it("in the base rate of the traffic strip", async () => {
    const user = userEvent.setup();
    render(
      <CanvasProviders scene={scene}>
        <Panels />
      </CanvasProviders>,
    );
    await user.click(screen.getByRole("button", { name: /^Traffic, / }));

    const field = await typeJunkThenLeave("Base rate", "-");

    expect(field).toHaveValue("2000");
  });

  it("and shows a figure that ends in a point without the point", async () => {
    render(
      <CanvasProviders scene={scene}>
        <Panels />
      </CanvasProviders>,
    );

    const field = await typeJunkThenLeave("Service time (p50)", "7.");

    expect(field).toHaveValue("7");
  });
});
