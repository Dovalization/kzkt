import { expect, within } from "storybook/test";

import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { components } from "@/components/canvas/registry";
import { useSolution } from "@/components/canvas/solution-provider";

import { canvasHarness, designScene, EDGE, NODE, seededDesign } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge, NodeInstance } from "kzkt/design/design";

/**
 * A node's settings on the grid of three columns, one component at a time, so each rule of the
 * layout has a panel that shows it: the two sections, a time in seconds, a lone time, a short unit,
 * a rate limit for each request class, and a component with no fleet.
 */
interface GridPanelProps {
  nodeId?: string;
  edgeId?: string;
}

function GridPanel({ nodeId, edgeId }: GridPanelProps) {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === nodeId));
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const solution = useSolution();
  const component = node && components.get(node.componentId);
  const panel =
    edge !== undefined ? (
      <EdgePanel edge={edge} state={solution.edges[edge.id]} />
    ) : (
      node &&
      component && <NodePanel node={node} component={component} state={solution.nodes[node.id]} />
    );

  return (
    <div className="ml-auto w-(--inspector-width) border-l border-border bg-card">{panel}</div>
  );
}

const seeded = seededDesign();

const extraNodes: NodeInstance[] = [
  { id: "live", label: "Order tracking sockets", componentId: "realtime-server", replicas: 3 },
  { id: "payments", label: "Payment provider", componentId: "external-api", replicas: 1 },
  {
    id: "egress",
    label: "Egress sidecar",
    componentId: "sidecar",
    replicas: 4,
    params: { serviceTimeP50Ms: 2500 },
  },
  {
    id: "gateway",
    label: "Public gateway",
    componentId: "api-gateway",
    replicas: 2,
    rateLimitRps: { byRequestClass: { orders: 800, browse: 3000 } },
  },
];

const nodes: NodeInstance[] = [
  ...seeded.nodes.map((node) => {
    if (node.id === NODE.orders) return { ...node, autoscale: { maxReplicas: 40 } };
    if (node.id !== NODE.records) return node;
    // As an import leaves it: the figures it read from the traces, each with its mark.
    return {
      ...node,
      params: { keySkew: 0.2, replicaCapacityRps: 20000 },
      provenance: { keySkew: { source: "assumed" }, replicaCapacityRps: { source: "assumed" } },
    } satisfies NodeInstance;
  }),
  ...extraNodes,
];

const extraEdges: Edge[] = extraNodes.map((node) => ({
  id: `orders-${node.id}`,
  from: { nodeId: NODE.orders },
  to: { nodeId: node.id },
  // A caller does not wait out a socket's lifetime, so the realtime server is not on its path.
  mode: node.componentId === "realtime-server" ? "async" : "sync",
  fanout: 1,
}));

const scene = designScene({
  nodes,
  edges: [
    ...seeded.edges.map((edge) =>
      edge.id === EDGE.ordersToHistory
        ? {
            ...edge,
            networkMs: 12,
            provenance: {
              from: { source: "assumed" as const },
              networkMs: { source: "assumed" as const },
            },
          }
        : edge,
    ),
    ...extraEdges,
  ],
});

const meta = {
  title: "Canvas/Inspector/NodeFieldGrid",
  component: GridPanel,
  decorators: [canvasHarness({ scene })],
} satisfies Meta<typeof GridPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Fleet holds the replicas, and Performance the figures of one replica, under "per replica". */
export const AppServerAutoscaled: Story = {
  args: { nodeId: NODE.orders },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("heading", { name: "Fleet" })).toBeVisible();
    await expect(panel.getByRole("heading", { name: /^Performance/ })).toHaveAccessibleName(
      "Performance, per replica",
    );
    const concurrency = panel.getByRole("spinbutton", { name: "Concurrency per replica" });
    await expect(concurrency).toHaveAccessibleDescription(
      /^How many requests one replica works on.* requests$/,
    );
    await expect(panel.getByText("Concurrency", { exact: true })).toBeVisible();
  },
};

/** The node's keys are a setting of the whole node, so the shards and the key skew are in Fleet. */
export const NoSqlStoreFromAnImport: Story = {
  args: { nodeId: NODE.records },
  play: async ({ canvasElement }) => {
    const fleetHeading = within(canvasElement).getByRole("heading", { name: "Fleet" });
    const fleetSection = fleetHeading.closest("section");
    if (!fleetSection) throw new Error("the Fleet heading should head a section");

    await expect(within(fleetSection).getByRole("spinbutton", { name: "Shards" })).toBeVisible();
    await expect(within(fleetSection).getByRole("spinbutton", { name: "Key skew" })).toBeVisible();
    await expect(within(fleetSection).getByText("Sharding strategy")).toBeVisible();
  },
};

/** A time whose default is a minute or more shows in seconds. The file keeps milliseconds. */
export const RealtimeServerInSeconds: Story = {
  args: { nodeId: "live" },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(canvasElement).toHaveTextContent("Connection lifetime (s)");
    await expect(
      panel.getByRole("spinbutton", { name: "Connection lifetime, p50" }),
    ).toHaveAccessibleDescription(/In seconds\./);
  },
};

/** A time with no pair takes one column. Its label drops the quantile, and its name keeps it. */
export const SidecarLoneTime: Story = {
  args: { nodeId: "egress" },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByText("Added latency", { exact: true })).toBeVisible();
    await expect(panel.getByRole("spinbutton", { name: "Added latency (p50)" })).toHaveValue(
      "2500",
    );
  },
};

/** A rate limit for each request class is a list: a field for each class, two to a row. */
export const GatewayRateLimitPerClass: Story = {
  args: { nodeId: "gateway" },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("spinbutton", { name: "Rate limit, Orders" })).toHaveValue("800");
    await expect(panel.getByRole("spinbutton", { name: "Rate limit, Order history" })).toHaveValue(
      "3000",
    );
  },
};

/** Somebody else runs a third-party API's fleet: one section, with no subtitle. */
export const ThirdPartyApi: Story = {
  args: { nodeId: "payments" },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.queryByRole("heading", { name: "Fleet" })).toBeNull();
    await expect(panel.getByRole("heading", { name: "Performance" })).toBeVisible();
  },
};

/** Queue capacity is the queue of one replica, so it is in Performance. */
export const Queue: Story = { args: { nodeId: NODE.notify } };

/** A client has its traffic on the same grid, and no Fleet. */
export const Client: Story = { args: { nodeId: NODE.client } };

/** On an imported edge, Network takes one column and Direction the two after it. */
export const EdgeFromAnImport: Story = {
  args: { edgeId: EDGE.ordersToHistory },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("spinbutton", { name: "Network" })).toHaveValue("12");
    await expect(panel.getByRole("button", { name: "Reverse" })).toBeVisible();
  },
};
