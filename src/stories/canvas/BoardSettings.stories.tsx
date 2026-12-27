import { expect, screen } from "storybook/test";

import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
import { BoardSettings } from "@/components/canvas/board-settings";

import { canvasHarness, designScene } from "./harness";

/** `--canvas-node-selected`, the colour of the current one. */
const CURRENT_CHOICE_RGB = "rgb(125, 211, 252)";
const ANIMATE_ON_OPEN_KEY = "kzkt.board.animateOnOpen";
const ANIMATE_ON_OPEN = "Animate the flow when the board opens";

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
  beforeEach: () => {
    localStorage.removeItem(ANIMATE_ON_OPEN_KEY);
  },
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
    await expect(steps).toHaveLength(SNAP_STEPS.length);
    await expect(steps.map((step) => step.textContent)).toEqual([
      "Fine",
      "Normal",
      "Wide",
      "Very wide",
    ]);
    await expect(steps[SNAP_STEPS.indexOf(GRID_STEP)]).toBeChecked();
    // The chosen segment has a thin frame in the colour of the current one, and its name stays white.
    const chosen = steps[SNAP_STEPS.indexOf(GRID_STEP)];
    await expect(chosen && getComputedStyle(chosen).boxShadow).toContain(CURRENT_CHOICE_RGB);
    await expect(chosen && getComputedStyle(chosen).color).not.toBe(CURRENT_CHOICE_RGB);
  },
};

/**
 * On a browser that draws on the CPU the animation starts paused: the switch is off, and the
 * popover says why in one line.
 */
export const OnASoftwareRenderer: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    window.interactionStore?.getState().setSoftwareRenderer(true);
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));

    await expect(await screen.findByRole("switch", { name: ANIMATE_ON_OPEN })).not.toBeChecked();
    await expect(screen.getByText(/Paused to keep this browser responsive/)).toBeVisible();
  },
};

/** A choice overrides the detection, and the line that explains the detection goes. */
export const OnASoftwareRendererChosenOn: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    window.interactionStore?.getState().setSoftwareRenderer(true);
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));

    await userEvent.click(await screen.findByRole("switch", { name: ANIMATE_ON_OPEN }));

    await expect(screen.getByRole("switch", { name: ANIMATE_ON_OPEN })).toBeChecked();
    await expect(screen.queryByText(/Paused to keep this browser responsive/)).toBeNull();
    await expect(localStorage.getItem(ANIMATE_ON_OPEN_KEY)).toBe("true");
  },
};

/**
 * On a GPU the switch is on. Turning it off is kept for the next time the board opens, and does
 * not pause the animation that runs now: Play and Pause do that.
 */
export const OnAGpuChosenOff: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));
    const animateOnOpen = await screen.findByRole("switch", { name: ANIMATE_ON_OPEN });
    await expect(animateOnOpen).toBeChecked();

    await userEvent.click(animateOnOpen);

    await expect(animateOnOpen).not.toBeChecked();
    await expect(localStorage.getItem(ANIMATE_ON_OPEN_KEY)).toBe("false");
    await expect(window.interactionStore?.getState().isAnimating).toBe(true);
    await expect(screen.queryByText(/Paused to keep this browser responsive/)).toBeNull();
  },
};

/** Choosing a step moves the one choice: a ladder never has two rungs chosen, or none. */
export const ChoosesAStep: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Board settings" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Wide" }));

    await expect(screen.getByRole("radio", { name: "Wide" })).toBeChecked();
    await expect(screen.getByRole("radio", { name: "Normal" })).not.toBeChecked();
  },
};
