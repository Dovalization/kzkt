import { LegendPopover } from "@/components/canvas/legend-popover";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What the board's colours and marks mean, as the board's own answer to
 * "why is that node red".
 *
 * Pure — no stores, no solve. It reads the same `STATUS_COLOUR` map the canvas
 * paints from and the same `WeaveSwatch` the tracks use, so the legend cannot
 * describe an encoding the board does not have. That is the entire reason it is
 * a component rather than a paragraph in the docs.
 */
const meta = {
  title: "Canvas/LegendPopover",
  component: LegendPopover,
  tags: ["autodocs"],
} satisfies Meta<typeof LegendPopover>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/**
 * Open, which is where the content is.
 *
 * The trigger holds the panel in local state with no prop to force it, so this
 * clicks it rather than passing `defaultOpen` — the same route a reader takes.
 */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};
