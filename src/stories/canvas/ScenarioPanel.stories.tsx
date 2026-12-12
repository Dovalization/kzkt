import { expect } from "storybook/test";

import { ScenarioPanel } from "@/components/canvas/scenario-panel";

import { canvasHarness, designScene, FIXTURE_SCENARIO_TITLE, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The problem, its objectives, and how the current design is doing against
 * them.
 *
 * `if (!scenario) return null` is the first line, which is why the last story
 * here renders nothing: on an ordinary document there is no problem to be
 * graded against, and the panel does not exist rather than showing an empty
 * scoreboard.
 *
 * Mounted `isSignedIn: false` like everything else in these stories, which has
 * a visible consequence worth knowing: submitting is local, so the reveal is
 * reachable without a server, and the panel offers to sign in to save the
 * attempt rather than pretending it saved one.
 */
const meta = {
  title: "Canvas/ScenarioPanel",
  component: ScenarioPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof ScenarioPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Collapsed, which is how it sits over the board until you ask. A long title wraps rather than cuts. */
export const Collapsed: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), className: "relative h-[560px]" })],
  play: async ({ canvas }) => {
    const title = await canvas.findByText(FIXTURE_SCENARIO_TITLE);

    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
  },
};

/** Open, with every objective graded against the seeded design. */
export const Open: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), className: "relative h-[560px]" })],
  play: async ({ canvas, userEvent }) => {
    // By its expanded state rather than by a label saying "show the brief". A
    // disclosure's NAME is the section it reveals — the scenario — and
    // `aria-expanded` is what carries open or closed. Both are needed: the
    // Reset to the starter trigger is a button with an `aria-expanded` of its own.
    await userEvent.click(
      canvas.getByRole("button", {
        expanded: false,
        name: (accessibleName) => accessibleName.includes(FIXTURE_SCENARIO_TITLE),
      }),
    );
  },
};

/** Turned up past what the starter can serve, so objectives start failing. */
export const Failing: Story = {
  decorators: [
    canvasHarness({ scene: scenarioScene(), trafficFactor: 12, className: "relative h-[560px]" }),
  ],
  play: async ({ canvas, userEvent }) => {
    // By its expanded state rather than by a label saying "show the brief". A
    // disclosure's NAME is the section it reveals — the scenario — and
    // `aria-expanded` is what carries open or closed. Both are needed: the
    // Reset to the starter trigger is a button with an `aria-expanded` of its own.
    await userEvent.click(
      canvas.getByRole("button", {
        expanded: false,
        name: (accessibleName) => accessibleName.includes(FIXTURE_SCENARIO_TITLE),
      }),
    );
  },
};

/** An ordinary document. Renders nothing — there is no problem to grade. */
export const NotAScenario: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: "relative h-[560px]" })],
};
