import { expect, screen } from "storybook/test";

import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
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
 * Two are not. **Snap to grid sets a board PREFERENCE**, not the document, and
 * it is the reason a story here opens the menu at all — without that, the menu
 * content exists in no story and axe never sees it. **Add node opens the
 * component palette** and adds nothing by itself; which component, and where,
 * are questions a menu of nineteen entries is the wrong shape for.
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

/**
 * The menu open, on the one item that is always in it.
 *
 * `SNAP_STEPS` is a ladder where each step divides the next, so two people on
 * one design with different steps land on coordinates the other also accepts —
 * which is what a free numeric field could not give, and why this is a radio
 * group rather than an input.
 *
 * It is also the story that found why the ladder is INLINE rather than in a
 * submenu: Base UI's `SubmenuRoot` puts a bare `<span aria-owns>` inside the
 * parent `role="menu"`, which `aria-required-children` forbids, and nothing had
 * ever opened a submenu for axe to see it.
 */
export const SnapStep: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  render: onBoard,
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByText(/right-click anywhere/i),
    });

    const steps = await screen.findAllByRole("menuitemradio");
    await expect(steps.map((step) => step.textContent)).toEqual(
      SNAP_STEPS.map((step) => `${step} units`),
    );
    // Whichever rung is the drawn grid, derived rather than written down: a
    // visible grid that nothing aligns to is a grid that is lying about what it
    // is, and that claim is about the DEFAULT rather than about 48.
    const checked = steps.filter((step) => step.getAttribute("aria-checked") === "true");
    await expect(checked.map((step) => step.textContent)).toEqual([`${GRID_STEP} units`]);
  },
};

/** One node — grouping is present but disabled, because one thing is not a group. */
export const OneNode: Story = {
  decorators: [canvasHarness({ scene: designScene(), nodeId: NODE.orders })],
  render: onBoard,
};

/** An edge, whose only structural action is removing it. */
export const AnEdge: Story = {
  decorators: [canvasHarness({ scene: designScene(), edgeId: EDGE.ordersToRecords })],
  render: onBoard,
};

/**
 * Add node, which is a route to the palette rather than an edit.
 *
 * Always shown, like Snap to grid and for the same reason: it is about the
 * board rather than about whatever was right-clicked.
 */
export const AddNode: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  render: onBoard,
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByText(/right-click anywhere/i),
    });

    await expect(await screen.findByRole("menuitem", { name: "Add node" })).toBeVisible();
  },
};
