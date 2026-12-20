import { expect } from "storybook/test";

import { BlastRadius } from "@/components/canvas/inspector/blast-radius";

import { canvasHarness, designScene, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { NodeInstance } from "kzkt/design/design";

/**
 * What else stops working if this node does.
 *
 * The question a diagram cannot answer and a solve can: remove the node, run it again, and report
 * the difference. It answers with no click, on a worker of its own. While a new answer is on its
 * way the old figures are gone and the working words stand in their place, so a figure on screen
 * is always the answer to the design on screen (ADR-052).
 *
 * `hasCapacity` false renders nothing at all: a `client` has no capacity to lose, so "what breaks
 * if it fails" is not a question about it.
 */
const meta = {
  title: "Canvas/Inspector/BlastRadius",
  component: BlastRadius,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-(--inspector-width) border border-border bg-card p-4",
    }),
  ],
} satisfies Meta<typeof BlastRadius>;

export default meta;

type Story = StoryObj<typeof meta>;

const nodeFrom = (id: string): NodeInstance => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should return a design scene");

  const node = scene.design.design.nodes.find((candidate) => candidate.id === id);
  if (!node) throw new Error(`the starter should carry a \`${id}\` node`);
  return node;
};

/** Answered with no click. A node that others depend on takes them with it. */
export const Answered: Story = {
  args: { node: nodeFrom(NODE.records), hasCapacity: true },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Takes with it" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /what breaks/i })).toBeNull();
  },
};

/** A node that nothing else depends on: one quiet line and no rows. */
export const NothingElseBreaks: Story = {
  args: { node: nodeFrom(NODE.mailer), hasCapacity: true },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Nothing else breaks")).toBeVisible();
    await expect(canvas.queryByRole("heading", { name: "Takes with it" })).toBeNull();
  },
};

/** A client. Renders nothing, because the question does not apply. */
export const NoCapacity: Story = {
  args: { node: nodeFrom(NODE.client), hasCapacity: false },
};
