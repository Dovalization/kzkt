import { expect } from "storybook/test";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The strip along the foot of the board, with the Issues list in it.
 *
 * The panel overlays the board, so its height is the board it covers. The Issues list is capped
 * at one height and scrolls past it, however many findings there are.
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
  const list = canvas.querySelector<HTMLElement>('.bottom-panel [role="tabpanel"]');
  if (!(list instanceof HTMLElement)) throw new Error("The panel has no list");
  return list;
};

/** No issues: the list takes only the room it needs, under its cap. */
export const ShortList: Story = {
  decorators: [canvasHarness({ scene: designScene({ edges: [] }) })],
  play: async ({ canvasElement, canvas }) => {
    await canvas.findByText(/no issues at the current traffic/i);
    await expect(listOf(canvasElement).clientHeight).toBeLessThan(112);
  },
};

/** Many findings: the list stops at its cap and scrolls, so it does not cover more of the board. */
export const ManyFindings: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvasElement, canvas, userEvent }) => {
    // A finding the starter has only under load, so the list is measured after the loaded solve.
    await canvas.findAllByText("Retry storm", {}, { timeout: 5000 });
    // The names of an issue on two calls add the lines that take the list past its cap.
    const [calls] = await canvas.findAllByRole("button", { name: /^2 calls:/ });
    if (!calls) throw new Error("an issue should be on two calls");
    await userEvent.click(calls);
    const list = listOf(canvasElement);

    await expect(list.clientHeight).toBe(112);
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  },
};
