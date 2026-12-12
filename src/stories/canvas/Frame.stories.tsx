import { expect, waitFor } from "storybook/test";

import { Canvas } from "@/components/canvas/canvas";

import { designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The whole frame of the board: header, toolbar, board, closed inspector, bottom panel and status
 * bar, in a short window.
 *
 * The closed inspector sits past the right edge of the canvas grid. With `overflow: hidden` the
 * grid could still be scrolled, and the toolbar and inspector slid out of view (A74). The frame
 * must not move at all: only the camera does.
 */
const meta = {
  title: "Canvas/Frame",
  component: Canvas,
  decorators: [
    (Story) => (
      <div className="h-[420px] w-[900px]">
        <Story />
      </div>
    ),
  ],
  args: {
    account: <span>A</span>,
    scene: designScene(),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DoesNotScroll: Story = {
  play: async ({ canvasElement }) => {
    const grid = canvasElement.querySelector<HTMLElement>(".canvas");
    await expect(grid).not.toBeNull();
    if (grid === null) return;

    grid.scrollLeft = 400;
    grid.scrollTop = 400;

    expect(grid.scrollLeft).toBe(0);
    expect(grid.scrollTop).toBe(0);
  },
};

/** The inspector stops where the bottom panel starts, so the panel is not covered at the right. */
export const InspectorStopsAboveThePanel: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const inspector = canvasElement.querySelector('[data-slot="sidebar-container"]');
      const panel = canvasElement.querySelector(".bottom-panel");
      if (!inspector || !panel) throw new Error("The frame has no inspector or no bottom panel");

      const panelTop = panel.getBoundingClientRect().top;
      expect(panel.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(inspector.getBoundingClientRect().bottom).toBeCloseTo(panelTop, 0);
    });
  },
};
