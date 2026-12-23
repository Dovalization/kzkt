import { expect, screen } from "storybook/test";

import { BoardContextMenu } from "@/components/canvas/board-context-menu";

import { BoardHost, canvasHarness, designScene, EDGE, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The board's right-click menu, whose contents are entirely a function of what
 * is selected.
 *
 * That is the interesting part and why the stories vary the SELECTION rather
 * than any argument: with nothing selected there is only "select all"; one node
 * earns duplicate, layer moves and delete; two earn grouping, which stays
 * disabled below two because a group of one is not a group.
 *
 * Every item dispatches a real `Command` into the design store — the same
 * mechanism undo, diff and history are built on, which is why none of them is
 * an ad-hoc mutation with a bespoke inverse.
 *
 * One is not. **Add a component opens the component palette** and adds nothing by
 * itself; which component, and where, are questions a menu of nineteen entries
 * is the wrong shape for. Its story is also the one that opens the menu, which
 * is the only way axe sees what the menu holds.
 */
const meta = {
  title: "Canvas/BoardContextMenu",
  tags: ["autodocs"],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * The trigger needs a sized, positioned region — the app hands it the board,
 * which fills its grid cell and has no intrinsic size of its own.
 */
const onBoard = () => (
  <BoardHost>
    {(hostRef) => (
      <BoardContextMenu hostRef={hostRef}>
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          Right-click anywhere on the board
        </div>
      </BoardContextMenu>
    )}
  </BoardHost>
);

/** Nothing selected: the menu offers what applies to the board itself. */
export const NothingSelected: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  render: onBoard,
};

/** One node — grouping is present but disabled, because one thing is not a group. */
export const OneNode: Story = {
  decorators: [canvasHarness({ scene: designScene(), nodeId: NODE.orders })],
  render: onBoard,
};

/** An edge, which can be reversed or removed. */
export const AnEdge: Story = {
  decorators: [canvasHarness({ scene: designScene(), edgeId: EDGE.ordersToRecords })],
  render: onBoard,
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByText(/right-click anywhere/i),
    });

    await expect(await screen.findByRole("menuitem", { name: "Reverse direction" })).toBeVisible();
  },
};

/**
 * Add a component, which is a route to the palette rather than an edit.
 *
 * Always shown, because it is about the board rather than about whatever was
 * right-clicked. The snap step was the other such item until it moved to
 * Board settings on 2026-09-10.
 */
export const AddNode: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  render: onBoard,
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByText(/right-click anywhere/i),
    });

    await expect(await screen.findByRole("menuitem", { name: "Add a component" })).toBeVisible();
  },
};
