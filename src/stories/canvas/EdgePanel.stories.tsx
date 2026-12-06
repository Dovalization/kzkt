import { expect, within } from "storybook/test";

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
 * part — "not modelled" lists what the edge DECLARES that the solver ignores,
 * like a retry's backoff or a circuit breaker's open duration. A panel that
 * showed those as inputs would imply they changed the numbers.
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

    await expect(panel.getByRole("button", { name: "Source of Mode: assumed" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Source of Direction: assumed" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Reverse" })).toBeVisible();
  },
};
