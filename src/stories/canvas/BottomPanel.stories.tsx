import { expect } from "storybook/test";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The strip along the foot of the board, with the Issues list in it.
 *
 * The panel overlays the board, so its height is the board it covers. The Issues list keeps one
 * height and scrolls, however many findings there are.
 */
const meta = {
  title: "Canvas/BottomPanel",
  component: BottomPanel,
  tags: ["autodocs"],
  decorators: [(Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>],
} satisfies Meta<typeof BottomPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const listOf = (canvas: HTMLElement): HTMLElement => {
  const list = canvas.querySelector<HTMLElement>(".bottom-panel")?.lastElementChild;
  if (!(list instanceof HTMLElement)) throw new Error("The panel has no list");
  return list;
};

/** One finding: the list is as tall as it is with many, so the panel does not move. */
export const OneFinding: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvasElement, canvas }) => {
    await canvas.findAllByText("→");
    await expect(listOf(canvasElement).clientHeight).toBe(112);
  },
};

/** Many findings: the list keeps its height and scrolls, so it does not cover more of the board. */
export const ManyFindings: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvasElement, canvas }) => {
    await canvas.findAllByText("→");
    const list = listOf(canvasElement);

    await expect(list.clientHeight).toBe(112);
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  },
};
