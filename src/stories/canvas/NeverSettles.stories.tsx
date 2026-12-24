import { expect, waitFor, within } from "storybook/test";

import { Board } from "@/components/canvas/board";
import { BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { components } from "@/components/canvas/registry";
import { useSolution } from "@/components/canvas/solution-provider";
import { TrafficBar } from "@/components/canvas/traffic-bar";

import { canvasHarness } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

/**
 * Billing and Webhooks send load to each other through calls nobody waits for, and neither has a
 * capacity limit, so the load grows with no end. Shoppers waits on Billing.
 */
const loop: Design = {
  title: "A loop with no end",
  nodes: [
    { id: "client", componentId: "client", label: "Shoppers", replicas: 1 },
    { id: "billing", componentId: "external-api", label: "Billing", replicas: 1 },
    { id: "webhooks", componentId: "external-api", label: "Webhooks", replicas: 1 },
  ],
  edges: [
    {
      id: "client-billing",
      from: { nodeId: "client" },
      to: { nodeId: "billing" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "billing-webhooks",
      from: { nodeId: "billing" },
      to: { nodeId: "webhooks" },
      mode: "async",
      fanout: 2,
    },
    {
      id: "webhooks-billing",
      from: { nodeId: "webhooks" },
      to: { nodeId: "billing" },
      mode: "async",
      fanout: 1,
    },
  ],
  layout: {
    client: { x: -336, y: 0 },
    billing: { x: 0, y: 0 },
    webhooks: { x: 336, y: 0 },
  },
};

const workload: WorkloadInput = {
  rps: 400,
  requestClasses: [
    { id: "browse", label: "Browse", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "story-never-settles", design: loop, workload },
};

const meta = {
  title: "Canvas/NeverSettles",
  tags: ["autodocs"],
  decorators: [
    (Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>,
    canvasHarness({ scene, nodeId: "webhooks" }),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

function WebhooksPanel() {
  const state = useSolution().nodes.webhooks;
  const node = loop.nodes.find((each) => each.id === "webhooks");
  const component = components.get("external-api");
  if (!node || !component) return null;
  return <NodePanel node={node} component={component} state={state} />;
}

/** The bar, the board and the inspector of Webhooks, where the load never settles. */
export const OnTheBoard: Story = {
  render: () => (
    <div className="flex w-[1240px] flex-col overflow-hidden rounded-lg border border-border">
      <TrafficBar />
      <div className="flex h-[520px]">
        <div className="board relative min-w-0 flex-1 overflow-hidden">
          <Board />
        </div>
        <div className="w-(--inspector-width) shrink-0 overflow-y-auto border-l border-border bg-card">
          <WebhooksPanel />
        </div>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () => {
        expect(canvasElement.querySelector("canvas")).not.toBeNull();
      },
      { timeout: 10_000 },
    );

    const [status] = await canvas.findAllByText("Never settles");
    await expect(status).toBeVisible();
    await expect(canvas.queryByText("Healthy")).toBeNull();
  },
};
