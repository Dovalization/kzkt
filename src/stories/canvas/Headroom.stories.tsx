import { TrafficSweep } from "@/components/canvas/inspector/traffic-sweep";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What gives way first, and at what multiple of today's traffic.
 *
 * This is the inspector's answer when nothing is selected — a blank panel would
 * be a wasted surface, and "what breaks first" is the question a reader arrives
 * with anyway.
 *
 * It is behind a button because it costs a solve per rung of the ladder, and
 * because the answer is only interesting when somebody asked. Every figure
 * comes from the same pure `solve()` the board uses, run at each multiplier.
 */
const meta = {
  title: "Canvas/Inspector/TrafficSweep",
  component: TrafficSweep,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-(--inspector-width) border border-border bg-card p-4",
    }),
  ],
} satisfies Meta<typeof TrafficSweep>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Unasked, which is how the panel sits until somebody wants the answer. */
export const Unasked: Story = {};

/** Asked. The rungs come from a real solve at each step of the ladder. */
export const Answered: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));
  },
};
