import { TrafficControl } from "@/components/canvas/traffic-control";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The traffic multiplier, and the workload behind it.
 *
 * Worth two stories because the panel is a different thing in each. On a
 * document you own the mix is yours to edit; in a scenario it is PINNED — the
 * problem states the traffic, and letting a solver be graded against a workload
 * the solver's author chose would make the grade meaningless.
 *
 * The multiplier stays live in both, because turning traffic up is how you find
 * what gives way, and that is a question about the design rather than about the
 * problem.
 *
 * Note the workload is not part of the `Design` — it is a pinned input to
 * `solve()`, which is why moving this slider is not an undoable edit.
 */
const meta = {
  title: "Canvas/TrafficControl",
  component: TrafficControl,
  tags: ["autodocs"],
} satisfies Meta<typeof TrafficControl>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnADocument: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
  },
};

export const PinnedByAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
  },
};

/** Closed, which is how it sits in the traffic bar most of the time. */
export const Closed: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};
