import { expect, waitFor } from "storybook/test";

import { Board } from "@/components/canvas/board";
import { BottomPanelProvider } from "@/components/canvas/bottom-panel";

import { canvasHarness, designScene, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The edge a card waits on, brightened in the selection colour.
 *
 * Under load the checkout's pool fills and it waits on the ledger. Selecting the checkout, or
 * pointing at it, puts a halo on the edge to the ledger, so the card's "waits on" row has a line
 * on the board to go with it. These stories are for looking: the halo is Pixi, and a play
 * function cannot read it.
 */
const meta = {
  title: "Canvas/WaitedOnEdge",
  tags: ["autodocs"],
  decorators: [(Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const onBoard = () => (
  <div className="board relative h-[520px] w-[960px] overflow-hidden rounded-lg border border-border">
    <Board />
  </div>
);

/** Pixi starts cold in the first story of a file, which takes past one second on a busy machine. */
const findBoardCanvas = (canvasElement: HTMLElement) =>
  waitFor(
    () => {
      expect(canvasElement.querySelector("canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );

/** The checkout selected: the edge to the ledger brightens. */
export const Selected: Story = {
  play: async ({ canvasElement }) => {
    await findBoardCanvas(canvasElement);
  },
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12, nodeId: NODE.orders })],
  render: onBoard,
};

/** The pointer on the checkout, with nothing selected: the same edge brightens. */
export const Hovered: Story = {
  play: async ({ canvasElement }) => {
    await findBoardCanvas(canvasElement);
  },
  decorators: [
    canvasHarness({
      scene: designScene(),
      trafficFactor: 12,
      hovered: { kind: "node", nodeId: NODE.orders },
    }),
  ],
  render: onBoard,
};
