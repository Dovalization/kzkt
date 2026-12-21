import { expect, userEvent, waitFor, within } from "storybook/test";

import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import { canvasHarness, EDGE, seededDesign, solveSeeded } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Edge } from "kzkt/design/design";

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
 * it states no direction. The import chooses both, and each choice says so
 * beside its label. The word is the menu that confirms it, and `Reverse` or a
 * choice of mode makes the value the user's.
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
      },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("button", { name: "Options for Call: assumed" })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Options for Direction: assumed" }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Reverse" })).toBeVisible();
  },
};

const awaited = argsFor(EDGE.ordersToNotify, 1);

/** An asynchronous call that the caller still waits on, as a request and its reply. */
export const AwaitedAsync: Story = {
  args: { ...awaited, edge: { ...awaited.edge, mode: "async", awaited: true } },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("combobox", { name: "Call" })).toHaveTextContent(
      "the caller waits for a reply",
    );
  },
};

const failing = argsFor(EDGE.ordersToRecords, 1);

/**
 * A breaker stated by its open share, and a fallback. The panel offers the share
 * as an input, and a note under it says the rest of the breaker is not modelled.
 */
export const BreakerAndFallback: Story = {
  args: {
    ...failing,
    edge: { ...failing.edge, circuitBreaker: { openShare: 0.2 }, fallback: "stale-cache" },
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByLabelText(/^Circuit breaker, open share/)).toHaveValue("20");
    await expect(panel.getByRole("combobox", { name: "Fallback" })).toHaveTextContent(
      "Stale cache",
    );
    await expect(panel.getByText(/the tripping itself/)).toBeVisible();

    // The breaker's help shows its first sentence, and the ⋯ beside the label holds the rest.
    await expect(
      panel.getByText("Your estimate of how often it is open, as a percent."),
    ).toBeVisible();
    await expect(panel.queryByText(/The model cannot trip or close a breaker/)).toBeNull();
    await expect(
      panel.getByRole("button", { name: "Options for Circuit breaker, open share: stated" }),
    ).toBeVisible();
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
