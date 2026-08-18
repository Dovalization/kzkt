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

/** Turned up until it gives way, so the readout carries errors and the badge grows. */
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
