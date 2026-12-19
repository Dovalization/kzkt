import { expect, screen } from "storybook/test";

import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
import { BoardSettings } from "@/components/canvas/board-settings";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * How the board behaves, as opposed to what the design says.
 *
 * It holds the snap step, which was a radio group in the board's right-click menu
 * until 2026-09-10. The step is a preference of the tab, so a story sets it and the
 * design in the harness does not change.
 */
const meta = {
  title: "Canvas/BoardSettings",
  component: BoardSettings,
  tags: ["autodocs"],
} satisfies Meta<typeof BoardSettings>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

/**
 * Open, with the step the board draws its grid at already chosen. A visible grid
 * that nothing aligns to would lie about what it is, so the claim is about the
 * DEFAULT and is derived from `GRID_STEP` rather than written down.
 */
export const Open: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));

    const steps = await screen.findAllByRole("radio");
    await expect(steps.map((step) => step.getAttribute("aria-label"))).toEqual(
      SNAP_STEPS.map((step) => `${step} units`),
    );
    await expect(screen.getByRole("radio", { name: `${GRID_STEP} units` })).toBeChecked();
  },
};

/**
 * On a browser that draws on the CPU the animation starts paused, and the popover says why in one line.
 */
export const OnASoftwareRenderer: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    window.interactionStore?.getState().setSoftwareRenderer(true);
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));

    await expect(await screen.findByText(/Paused to keep this browser responsive/)).toBeVisible();
  },
};

/** Choosing a step moves the one choice: a ladder never has two rungs chosen, or none. */
export const ChoosesAStep: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));
    await userEvent.click(await screen.findByRole("radio", { name: "48 units" }));

    await expect(screen.getByRole("radio", { name: "48 units" })).toBeChecked();
    await expect(screen.getByRole("radio", { name: `${GRID_STEP} units` })).not.toBeChecked();
  },
};
