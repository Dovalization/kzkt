import { expect, within } from "storybook/test";

import { TrafficBar } from "@/components/canvas/traffic-bar";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The strip above the board: what the traffic is, and what the system is doing
 * about it.
 *
 * It sits above the canvas rather than below it because these are the frame you
 * read the picture THROUGH — the numbers arrive before the shape they describe
 * rather than after it.
 *
 * No props. It composes the traffic control and the findings summary, so what
 * it shows is entirely a function of the scene it is mounted in.
 */
const meta = {
  title: "Canvas/TrafficBar",
  component: TrafficBar,
  tags: ["autodocs"],
} satisfies Meta<typeof TrafficBar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A document at rest — a findings badge, because the corpus starter has one. */
export const Default: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

/** Turned up until it gives way, so the reading carries errors and the badge grows. */
export const UnderLoad: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
};

/**
 * A scenario, where findings are withheld until submit — so the bar carries the
 * traffic control alone and says nothing about what it found.
 */
export const InAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene() })],
};

/**
 * A canvas with nothing wired up yet, where the honest answer to both figures
 * is that there is not one.
 *
 * Every metric here is a question about how the SERVED traffic fared, and
 * traffic that reaches nothing fares beautifully — so this read `p99 0.0ms ·
 * 0.0% errors` until 2026-09-04, an empty board reporting a perfect system.
 * The grading layer had already refused to grade it and said why; the header
 * had not been told. It uses the grading layer's own predicate now rather than
 * a second reading of it.
 */
export const NothingWiredUpYet: Story = {
  decorators: [canvasHarness({ scene: designScene({ edges: [] }) })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Every readout, each by its own text: the two latency figures alone, the
    // p50 and the p99, and the error one, which carries its unit.
    await expect(canvas.getAllByText("—")).toHaveLength(2);
    await expect(canvas.getByText("— errors")).toBeVisible();
    // The figures it would otherwise have claimed.
    await expect(canvas.queryByText(/0\.0ms/)).toBeNull();
    await expect(canvas.queryByText(/0\.0% errors/)).toBeNull();
  },
};

/** And the same bar on a design that DOES carry its traffic still reports. */
export const StillReportsWhenWired: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByText("—")).toBeNull();
    await expect(canvas.queryByText("— errors")).toBeNull();
  },
};
