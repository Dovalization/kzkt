import { expect } from "storybook/test";

import { HeadroomLine } from "@/components/canvas/headroom-line";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Headroom as one figure and the reason for it. While a ladder runs, the line shows the range that
 * the finished solves prove, as text that shimmers, and no old figure. The update shows after
 * 150 ms. With reduced motion the text stays still.
 */
const meta = {
  title: "Canvas/Headroom line",
  component: HeadroomLine,
  tags: ["autodocs"],
  args: {
    range: { lowerFactor: 0, upperFactor: undefined },
    isRunning: true,
    settledReason: undefined,
    tone: "status-idle",
    className: "w-80",
  },
} satisfies Meta<typeof HeadroomLine>;

export default meta;

type Story = StoryObj<typeof meta>;

const UPDATE_TIMEOUT_MS = 2000;

/** The updating line, whose figure is a mono span inside the words. */
const isUpdatingLine =
  (text: string) =>
  (_content: string, element: Element | null): boolean =>
    element?.tagName === "P" && element.textContent === text;

/** No solve has finished, so the line claims nothing and the whole track is open. */
export const NoSolveDone: Story = {
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(isUpdatingLine("If traffic grows: …"), undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(canvas.getByText("Trying traffic up to 16×")).toBeVisible();
  },
};

/** Every solve up to 3× held, and none failed. */
export const HeldUpTo3: Story = {
  args: { range: { lowerFactor: 3, upperFactor: undefined } },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(isUpdatingLine("If traffic grows: above 3×"), undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(canvas.getByText("Holds at 3×, still trying higher")).toBeVisible();
  },
};

/** Held at 4×, failed at 6×. */
export const BetweenHeldAndFailed: Story = {
  args: { range: { lowerFactor: 4, upperFactor: 6 } },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(isUpdatingLine("If traffic grows: between 4× and 6×"), undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(canvas.getByText("Holds at 4×, not at 6×")).toBeVisible();
  },
};

/** The two are one step of the slider apart, so the figure is known and the run still checks. */
export const OneStepApart: Story = {
  args: { range: { lowerFactor: 5.25, upperFactor: 5.5 } },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(isUpdatingLine("If traffic grows: 5.5×"), undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(canvas.getByText("Holds at 5.25×, not at 5.5×")).toBeVisible();
  },
};

/** The run ended: a neutral figure for a failure that is not here yet, and why it stops there. */
export const Settled: Story = {
  args: {
    range: { lowerFactor: 4, upperFactor: 4.25 },
    isRunning: false,
    settledReason: "starts shedding above 90% utilisation, at 99%",
    tone: undefined,
  },
  play: async ({ canvas }) => {
    const figure = canvas.getByText("4.25×");
    await expect(figure).toBeVisible();
    await expect(figure.className).not.toMatch(/\btext-status-/);
    await expect(canvas.getByText("starts shedding above 90% utilisation, at 99%")).toBeVisible();
  },
};

/** The failure is already here: the figure takes the tone of the status now. */
export const FailsToday: Story = {
  args: {
    range: { lowerFactor: 0, upperFactor: 1 },
    isRunning: false,
    settledReason: undefined,
    tone: "status-shedding",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("1×")).toHaveClass("text-status-shedding");
  },
};

/** Nothing gives way up to the top of the ladder. */
export const PastSixteen: Story = {
  args: {
    range: { lowerFactor: 16, upperFactor: undefined },
    isRunning: false,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("≥16×")).toBeVisible();
    await expect(canvas.getByText("at least 16×")).toHaveClass("sr-only");
  },
};
