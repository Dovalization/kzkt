import { BlastRadius } from "@/components/canvas/inspector/blast-radius";

import { canvasHarness, designScene, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { NodeInstance } from "kzkt/design/design";

/**
 * What else stops working if this node does.
 *
 * The question a diagram cannot answer and a solve can: remove the node, run it
 * again, and report the difference. It is behind a button rather than always
 * shown because it costs a second solve and most of the time nobody is asking.
 *
 * `hasCapacity` false renders nothing at all — a `traffic.client` has no
 * capacity to lose, so "what breaks if it fails" is not a question about it.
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

export const Unasked: Story = {
  args: { node: nodeFrom(NODE.records), hasCapacity: true },
};

/** Asked. The readouts and the list underneath only exist after the second solve. */
export const Answered: Story = {
  args: { node: nodeFrom(NODE.records), hasCapacity: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks/i }));
  },
};

/** A client. Renders nothing, because the question does not apply. */
export const NoCapacity: Story = {
  args: { node: nodeFrom(NODE.client), hasCapacity: false },
};
