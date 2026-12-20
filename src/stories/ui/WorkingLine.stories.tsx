import { WorkingLine } from "@/components/ui/working-line";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The words that stand where an answer is being worked out.
 *
 * Text, not a bar: it says what is happening, and a figure that was there a moment ago is gone
 * rather than shown old. The words shimmer, and with reduced motion they stay still.
 */
const meta = {
  title: "UI/WorkingLine",
  component: WorkingLine,
  tags: ["autodocs"],
  args: { words: "Checking what breaks…" },
} satisfies Meta<typeof WorkingLine>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, step }) => {
    await step("it shows after the delay", async () => {
      await canvas.findByText("Checking what breaks…", undefined, { timeout: 2000 });
    });
  },
};
