import { expect, waitFor, within } from "storybook/test";

import { BlastRadiusFoot, BlastRadiusRow } from "@/components/canvas/inspector/blast-radius";

import { canvasHarness, designScene, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { ComponentProps } from "react";

/**
 * What else stops working if this node does: the third row of the status block, and under it the
 * nodes it takes with it, the worst first, three at most and then a count. The two changes of the
 * whole system are at the foot of the block. It answers with no click, on a worker of its own.
 * While a new answer is on its way the old figures are gone and the working words stand in their
 * place, so a figure on screen is always the answer to the design on screen (ADR-052).
 */
type BlastRadiusRowProps = ComponentProps<typeof BlastRadiusRow>;

const meta = {
  title: "Canvas/Inspector/BlastRadius",
  component: BlastRadiusRow,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-(--inspector-width) border border-border bg-card p-4",
    }),
  ],
  render: (args: BlastRadiusRowProps) => (
    <div className="flex flex-col gap-1">
      <BlastRadiusRow {...args} />
      <BlastRadiusFoot {...args} />
    </div>
  ),
} satisfies Meta<typeof BlastRadiusRow>;

export default meta;

type Story = StoryObj<typeof meta>;

const comparisonWith = (errorRates: Record<string, number>): SolveComparison => ({
  p99Ms: 0,
  errorRate: 0.999,
  availability: -0.999,
  totalRps: 0,
  affected: Object.entries(errorRates).map(([nodeId, errorRate]) => ({ nodeId, errorRate })),
  appeared: [],
  disappeared: [],
});

const group = (canvasElement: HTMLElement) =>
  within(within(canvasElement).getByRole("group", { name: "If this dies" }));

/** The answer is on its way: the working words, after a short delay, and no figure. */
export const Working: Story = {
  args: { work: { kind: "working" }, nodeId: NODE.records },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(
        group(canvasElement).getByText("Checking what breaks…", {
          selector: "[data-slot=working-line]",
        }),
      ).toBeVisible(),
    );
    await expect(group(canvasElement).getByRole("status")).toHaveTextContent(
      "Checking what breaks…",
    );
    await expect(within(canvasElement).queryByText("p99 of the answered")).toBeNull();
  },
};

/** Three nodes depend on it: the row says so in the error tone, and names each with its errors. */
export const TakesNodesWithIt: Story = {
  args: {
    work: {
      kind: "answered",
      comparison: comparisonWith({ client: 0.999, edge: 0.999, orders: 0.999 }),
    },
    nodeId: NODE.records,
  },
  play: async ({ canvasElement }) => {
    await expect(group(canvasElement).getByText("takes 3 with it")).toBeVisible();
    await expect(group(canvasElement).getByText("Shoppers")).toBeVisible();
    await expect(group(canvasElement).getAllByText("+99.9% errors")).toHaveLength(3);
    await expect(within(canvasElement).getAllByText("If this dies")).toHaveLength(2);
    await expect(within(canvasElement).getByText("p99 of the answered")).toBeVisible();
  },
};

/** More than three: the three worst are named and the rest are counted. */
export const MoreThanThree: Story = {
  args: {
    work: {
      kind: "answered",
      comparison: comparisonWith({
        client: 0.999,
        edge: 0.9,
        orders: 0.8,
        history: 0.7,
        ledger: 0.6,
        mailer: 0.1,
      }),
    },
    nodeId: NODE.records,
  },
  play: async ({ canvasElement }) => {
    await expect(group(canvasElement).getByText("takes 6 with it")).toBeVisible();
    await expect(group(canvasElement).getByText("Shoppers")).toBeVisible();
    await expect(group(canvasElement).queryByText("Mailer")).toBeNull();
    await expect(group(canvasElement).getByText("and 3 more")).toBeVisible();
  },
};

/** A node that nothing else depends on: one value, no names and no foot. */
export const NothingElseBreaks: Story = {
  args: {
    work: { kind: "answered", comparison: comparisonWith({}) },
    nodeId: NODE.mailer,
  },
  play: async ({ canvasElement }) => {
    await expect(group(canvasElement).getByText("Nothing else breaks")).toBeVisible();
    await expect(within(canvasElement).getAllByText("If this dies")).toHaveLength(1);
  },
};

/** A client has no capacity to lose: no row and no foot. */
export const NoCapacity: Story = {
  args: { work: { kind: "none" }, nodeId: NODE.client },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("group", { name: "If this dies" })).toBeNull();
    await expect(within(canvasElement).queryByText("If this dies")).toBeNull();
  },
};
