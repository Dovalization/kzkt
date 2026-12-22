import { expect, userEvent, waitFor, within } from "storybook/test";

import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import { canvasHarness, designScene, EDGE, NODE, seededDesign, solveSeeded } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Everything about one edge — and edges getting a panel at all is the half most
 * tools skip.
 *
 * The interesting fields live here rather than on a node: mode, retries,
 * timeout, fan-out, and which segments the edge carries. So does the honest
 * part — a note under a field says what the edge DECLARES there that the solver
 * ignores, like a retry's backoff or a circuit breaker's open duration. A panel that
 * showed those as inputs would imply they changed the numbers. The open share
 * of a breaker is an input, because it is the one part of a breaker the solver
 * reads.
 */
const meta = {
  title: "Canvas/Inspector/EdgePanel",
  component: EdgePanel,
  tags: ["autodocs"],
  decorators: [canvasHarness({ className: "w-(--inspector-width) border border-border bg-card" })],
} satisfies Meta<typeof EdgePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const edgeOrThrow = (id: string): Edge => {
  const edge = seededDesign().edges.find((candidate) => candidate.id === id);
  if (!edge) throw new Error(`the starter should carry an \`${id}\` edge`);
  return edge;
};

const argsFor = (id: string, trafficFactor: number) => ({
  edge: edgeOrThrow(id),
  state: solveSeeded(trafficFactor).edges[id],
});

/**
 * The corpus's flawed edge: three attempts, no timeout — which is what
 * `retry.without-timeout` fires on, and what makes this the one starter
 * that produces a finding without anybody breaking it.
 */
export const RetriesWithoutATimeout: Story = { args: argsFor(EDGE.ordersToRecords, 1) };

/** The same edge under load, where the readings turn and the wait shows. */
export const UnderLoad: Story = { args: argsFor(EDGE.ordersToRecords, 12) };

/** The entry edge, whose numbers are the traffic arriving rather than a fan-out. */
export const AtTheEdge: Story = { args: argsFor(EDGE.clientToEdge, 4) };

/** Before a solve. Editable throughout — incompleteness never blocks anything. */
export const Unsolved: Story = {
  args: { ...argsFor(EDGE.ordersToRecords, 1), state: undefined },
};

const fromAnImport = argsFor(EDGE.ordersToRecords, 1);

/**
 * An edge that an import made.
 *
 * A manifest gives the address of a callee and states no mode, and for a broker
 * it states no direction. The import chooses both, and each line shows the
 * import's mark. The line's panel confirms it, and `Reverse` or a choice of mode
 * makes the value the user's. A stated edge has no Direction line.
 */
export const FromAnImport: Story = {
  args: {
    ...fromAnImport,
    edge: {
      ...fromAnImport.edge,
      provenance: {
        mode: { source: "assumed" },
        from: { source: "assumed" },
        to: { source: "assumed" },
        fanout: { source: "assumed" },
        retry: { source: "assumed" },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Call: Sync" })).toHaveAccessibleDescription(
      expect.stringContaining("Source: Assumed."),
    );
    await expect(panel.getByRole("button", { name: "Reverse" })).toBeVisible();
  },
};

const awaited = argsFor(EDGE.ordersToNotify, 1);

/** An asynchronous call that the caller still waits on, as a request and its reply. */
export const AwaitedAsync: Story = {
  args: { ...awaited, edge: { ...awaited.edge, mode: "async", awaited: true } },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Call: Awaited" })).toHaveTextContent("Awaited");
  },
};

const failing = argsFor(EDGE.ordersToRecords, 1);

/**
 * A breaker stated by its open share, and a fallback, under "When it fails". The help of
 * each is in the panel beside the line, and Limits says the rest of the breaker is
 * not modelled.
 */
export const BreakerAndFallback: Story = {
  args: {
    ...failing,
    edge: { ...failing.edge, circuitBreaker: { openShare: 0.2 }, fallback: "stale-cache" },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const breaker = panel.getByRole("spinbutton", { name: "Breaker open" });

    await expect(breaker).toHaveValue("20");
    await expect(panel.getByRole("combobox", { name: "Fallback" })).toHaveTextContent(
      "Stale cache",
    );
    await expect(panel.getByText(/the tripping itself/)).toBeVisible();
    await expect(breaker).toHaveAccessibleDescription(
      expect.stringContaining("The model cannot trip or close a breaker."),
    );
    await expect(
      panel.queryByText("Your estimate of how often it is open, as a percent."),
    ).toBeNull();
  },
};

const openPanels = () => document.querySelectorAll("[data-slot=caller-wait-panel]");

/** A keyboard reaches the caller wait p99, and its panel opens on the focus with the p50. Escape closes it. */
export const CallerWaitOnFocus: Story = {
  args: argsFor(EDGE.ordersToRecords, 1),
  play: async ({ canvasElement }) => {
    const target = within(canvasElement).getByRole("button", { name: /^Caller wait p99/ });
    while (document.activeElement !== target) await userEvent.tab();

    await waitFor(() => {
      expect(openPanels()).toHaveLength(1);
      expect(openPanels()[0]).toHaveTextContent(
        /^Caller wait p99 [\d.]+ms.*p50[\d.]+ms.*p99[\d.]+ms$/,
      );
    });
    await expect(target).toHaveAccessibleDescription(/^p50 [\d.]+ms$/);
    await expect(within(canvasElement).queryByText("Caller wait p50")).toBeNull();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(openPanels()).toHaveLength(0);
    });
  },
};

const LONG_LABEL = "queue the receipt for the nightly export to the finance ledger";
const longNamed = seededDesign();
const longEdge: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), mode: "async", label: LONG_LABEL };
const longNodes = longNamed.nodes.map((node) => {
  if (node.id === NODE.orders) return { ...node, label: "Checkout API for the storefront" };
  if (node.id === NODE.records) return { ...node, label: "Order records in the primary region" };
  return node;
});
const longEdges = longNamed.edges.map((edge) => (edge.id === longEdge.id ? longEdge : edge));

/** A long label and long node names: the title wraps, and the label is cut with its whole text kept. */
export const LongLabelAndNames: Story = {
  args: { edge: longEdge, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ nodes: longNodes, edges: longEdges }) })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Call: Async" })).toBeVisible();
    await expect(panel.getByRole("button", { name: LONG_LABEL })).toBeVisible();
  },
};

const twin: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), id: "orders-records-again" };
const labelled: Edge = { ...edgeOrThrow(EDGE.ordersToRecords), label: "fetch line items" };
const twinEdges = [
  ...seededDesign().edges.map((edge) => (edge.id === labelled.id ? labelled : edge)),
  twin,
];

/** Two edges join the same ends, so the call has a qualifier beside it, and the label follows. */
export const TwoBetweenTheSameEnds: Story = {
  args: { edge: labelled, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ edges: twinEdges }) })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const line = canvasElement.querySelector("[data-slot=edge-kind]");

    await expect(line).toHaveTextContent(/of 2/);
    await expect(panel.getByRole("button", { name: "fetch line items" })).toBeVisible();
  },
};

const ownValues: Edge = {
  ...edgeOrThrow(EDGE.ordersToRecords),
  trafficShare: { byRequestClass: { orders: 1 }, default: 1 },
  timeoutMs: { byRequestClass: { orders: 5000 }, default: 800 },
  retry: { byRequestClass: { orders: { attempts: 1, budgetShare: 1 } }, default: { attempts: 3 } },
  circuitBreaker: { openShare: 1 },
  fallback: "default-value",
  provenance: {
    trafficShare: { source: "assumed" },
    timeoutMs: { source: "assumed" },
    circuitBreaker: { source: "assumed" },
  },
};
const ownValuesEdges = seededDesign().edges.map((edge) =>
  edge.id === ownValues.id ? ownValues : edge,
);

/**
 * Orders keeps its own share, timeout and retries, so their links are broken. The widest figures
 * a field takes are here, with an import's mark in three of them: 5000 ms, 100 %, a breaker open
 * all the time, and Default value.
 */
export const AClassWithItsOwnValues: Story = {
  args: { edge: ownValues, state: undefined },
  decorators: [canvasHarness({ scene: designScene({ edges: ownValuesEdges }) })],
  play: async ({ canvasElement }) => {
    const orders = within(within(canvasElement).getByRole("region", { name: "Orders" }));

    await expect(
      orders.getByRole("button", {
        name: "Attempts and retry budget are only for Orders. Click to use the shared values.",
      }),
    ).toBeVisible();
    await expect(orders.getByRole("spinbutton", { name: "Timeout" })).toHaveValue("5000");
  },
};

const seededScene = designScene();
const ONE_CLASS: WorkloadInput = {
  rps: 1200,
  requestClasses: [
    { id: "orders", label: "Orders", entryNodeId: NODE.client, traffic: { share: 1 } },
  ],
};
const oneClassScene: CanvasScene =
  seededScene.name === "design"
    ? { ...seededScene, design: { ...seededScene.design, workload: ONE_CLASS } }
    : seededScene;

/** With one class there is nothing to share, so the fields stand on the grid with no links. */
export const OneRequestClass: Story = {
  args: argsFor(EDGE.ordersToRecords, 1),
  decorators: [canvasHarness({ scene: oneClassScene })],
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("spinbutton", { name: "Attempts" })).toBeVisible();
    await expect(panel.queryByRole("button", { name: /^Attempts and retry budget/ })).toBeNull();
  },
};
