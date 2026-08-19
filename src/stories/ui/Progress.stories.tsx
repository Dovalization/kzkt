import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A determinate bar, composed from its three parts.
 *
 * Its one consumer is the countdown under a toast, where it is `aria-hidden`:
 * a `progressbar` ticking 100 → 0 on every toast is noise, and the toast's own
 * title is the announcement. Used for real progress it keeps its role, which is
 * why `Labelled` passes an `aria-label` — axe asks for one, correctly.
 */
const meta = {
  title: "UI/Progress",
  component: Progress,
  tags: ["autodocs"],
  args: { value: 62 },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Progress>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Labelled: Story = {
  render: () => (
    <Progress value={62} aria-label="Import progress">
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </Progress>
  ),
};

/** The range, so the track and the indicator can be compared at a glance. */
export const Values: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {[0, 35, 70, 100].map((value) => (
        <Progress key={value} value={value} aria-label={`${String(value)} percent`}>
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
      ))}
    </div>
  ),
};
