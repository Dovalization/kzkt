import { buildScenarioRegistry } from "kzkt/registry/loader";
import { expect } from "storybook/test";

import { ScenarioCrests } from "@/components/menu/scenario-crests";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The starting system of a scenario as the discs a card wears on the board. The scenarios are the
 * corpus's own, so the longest chain and the one with no starter are the real ones.
 */
const meta = {
  title: "App/ScenarioCrests",
  component: ScenarioCrests,
  tags: ["autodocs"],
} satisfies Meta<typeof ScenarioCrests>;

export default meta;

type Story = StoryObj<typeof meta>;

const scenarios = [...buildScenarioRegistry().values()];
const withStarter = scenarios.filter((scenario) => scenario.starter !== undefined);
const longest = withStarter.reduce((most, each) =>
  (each.starter?.nodes.length ?? 0) > (most.starter?.nodes.length ?? 0) ? each : most,
);
const withoutStarter = scenarios.find((scenario) => scenario.starter === undefined);
if (!withoutStarter) throw new Error("The corpus has a scenario with no starter.");

/** The longest starter of the registry: one disc per node, and the count under it. */
export const LongestStarter: Story = {
  args: { scenario: longest },
  play: async ({ canvas }) => {
    const nodeCount = longest.starter?.nodes.length ?? 0;

    await expect(canvas.getAllByTitle(/.+/)).toHaveLength(nodeCount);
    await expect(canvas.getByText(`${String(nodeCount)} nodes`)).toBeVisible();
  },
};

/** A scenario with no starter: the client alone, and the words that say why. */
export const WithoutAStarter: Story = {
  args: { scenario: withoutStarter },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByTitle(/.+/)).toHaveLength(1);
    await expect(
      canvas.getByText("Starts with only the client: you build the rest."),
    ).toBeVisible();
  },
};

/** Every scenario in a column, to read the chains against each other. */
export const Registry: Story = {
  args: { scenario: longest },
  render: () => (
    <div className="flex w-72 flex-col gap-3">
      {scenarios.map((scenario) => (
        <ScenarioCrests key={scenario.id} scenario={scenario} />
      ))}
    </div>
  ),
};
