import { expect, screen } from "storybook/test";

import { WorkloadPanel } from "@/components/canvas/inspector/workload-panel";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The traffic model: where requests enter, at what rate, and in what mix.
 *
 * The workload is NOT part of the design — it is a pinned input to `solve()`,
 * which is why editing it here is not an undoable edit and why a scenario can
 * hold it fixed while the document stays yours.
 *
 * That split is the axis these stories vary. In a scenario the panel is a
 * reading, because a design graded against a workload its own author chose
 * would make the grade meaningless.
 */
const meta = {
  title: "Canvas/Inspector/WorkloadPanel",
  component: WorkloadPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof WorkloadPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const PANEL = "w-(--inspector-width) border border-border bg-card p-4";

/** Yours to edit: entry point, rate, and the read/write split. */
export const OnADocument: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
};

/** Pinned by a scenario, so it states the workload rather than offering it. */
export const PinnedByAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), className: PANEL })],
};

/**
 * The per-segment editor, which the simple read/write form cannot express.
 *
 * Reached by asking for it, exactly as a reader would — the panel starts simple
 * because most workloads are, and multi-segment is the case that needs the
 * extra surface rather than the default that pays for it.
 */
export const Segments: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /customi[sz]e traffic segments/i }));
  },
};

/**
 * Removing a segment asks first, and says what it costs.
 *
 * The workload is a pinned INPUT rather than part of the document, so no
 * `Command` can undo this — and every `Edge.carries` naming the segment stops
 * carrying it. That is why this is the one workload edit behind a dialog.
 */
export const RemovingASegment: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /customi[sz]e traffic segments/i }));

    const [first] = await canvas.findAllByRole("button", { name: /^remove /i });
    if (!first) throw new Error("expected a remove control per segment");
    await userEvent.click(first);

    await expect(await screen.findByText(/remove this segment\?/i)).toBeVisible();
  },
};
