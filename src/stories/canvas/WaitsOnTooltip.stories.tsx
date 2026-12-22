import { expect, waitFor } from "storybook/test";

import { WaitsOnTooltip } from "@/components/canvas/waits-on-tooltip";

import { BoardHost, canvasHarness, designScene, markAt, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The whole name of the node a card waits on.
 *
 * The card's "waits on" row has room for ten characters, so "Order ledger" reads "Order…dger"
 * there. Hovering the row gives the name in full.
 */
const meta = {
  title: "Canvas/WaitsOnTooltip",
  tags: ["autodocs"],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const onBoard = () => <BoardHost>{(hostRef) => <WaitsOnTooltip hostRef={hostRef} />}</BoardHost>;

const findPanel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');

/** The panel needs the solve of the raised traffic, which a busy machine can delay past a second. */
const AFTER_THE_SOLVE = { timeout: 20000 } as const;

/** Under load, the checkout's pool fills and it waits on the ledger. */
export const UnderLoad: Story = {
  play: async () => {
    await waitFor(() => {
      expect(findPanel()?.textContent).toBe("Waits on Order ledger");
    }, AFTER_THE_SOLVE);
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      trafficFactor: 12,
      hovered: { kind: "waitsOn", nodeId: NODE.orders, screen: markAt(300, 200, 14) },
    }),
  ],
  render: onBoard,
};

/** At rest nothing waits, so a hover left over from a loaded solve shows no panel. */
export const NothingWaitedOn: Story = {
  play: async () => {
    expect(findPanel()).toBeNull();
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      hovered: { kind: "waitsOn", nodeId: NODE.orders, screen: markAt(300, 200, 14) },
    }),
  ],
  render: onBoard,
};
