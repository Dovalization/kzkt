import { HistoryTimeline } from "@/components/canvas/history-timeline";

import { canvasHarness } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Every edit as a bar, and every bar as a solve.
 *
 * The strip is not a log — each bar is the design AS OF that point, re-solved,
 * so its height and colour say what the system was doing then. That is only
 * affordable because `solve()` is pure and cached: same input, same output, no
 * clock and no ambient state.
 *
 * It shows the last 24 and says so when there are more. The bound is on the
 * READ rather than on the record — commands are a few hundred bytes, so storage
 * was never the constraint; holding ten thousand solves in a client is.
 */
const meta = {
  title: "Canvas/HistoryTimeline",
  component: HistoryTimeline,
  tags: ["autodocs"],
  decorators: [canvasHarness()],
} satisfies Meta<typeof HistoryTimeline>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A freshly opened document — one point, and nothing to compare it against yet. */
export const JustOpened: Story = {};

/** Turned up, so the bars carry the error bands rather than sitting flat. */
export const UnderLoad: Story = {
  decorators: [canvasHarness({ trafficFactor: 12 })],
};
