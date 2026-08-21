import { expect, userEvent } from "storybook/test";

import { SyncIndicator } from "@/components/canvas/sync-indicator";

import { canvasHarness, designScene, repositoryDesignScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Where a design stands with its repository, and the button that settles it.
 *
 * **This is what pays for a thirty-second commit window.** `docs/MILESTONE-31.md`
 * sets the auto-commit debounce there, which means up to half a minute of work
 * exists only in the tab — a sixty-fold increase on the Postgres path's half a
 * second. At that window an indicator is not decoration: without one, the way
 * to find out whether your work is safe is to reload and see.
 *
 * The states themselves are decided by `syncStateFrom`, which is pure and
 * exhausted in `tests/git-provider-write.test.ts`. What these stories cover is
 * the half a unit test cannot: that the control renders, that it opens, and
 * that it is **absent entirely** for a design living in Postgres.
 */
const meta = {
  title: "Canvas/SyncIndicator",
  component: SyncIndicator,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: repositoryDesignScene(),
      className: "flex items-center justify-end border border-border bg-card p-3",
    }),
  ],
} satisfies Meta<typeof SyncIndicator>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Nothing pending: the design on screen is the last commit.
 *
 * `clean` and `dirty` are the two states that do NOT take a colour — an
 * indicator lit through most of an editing session is one nobody reads when it
 * finally means something.
 */
export const Clean: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /committed — main/i })).toBeVisible();
  },
};

/**
 * The checkpoint, which is the escape hatch that makes the long window
 * acceptable: a way to say "make this durable" without waiting for a debounce.
 *
 * Its message is drafted from the command log rather than blank — possible only
 * because commands are semantic, which is what Phase 15 bought and Phase 16
 * persisted. A tool whose undo stack was snapshots would have nothing to write
 * here but a timestamp.
 */
export const Checkpointing: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /committed — main/i }));

    const owner = canvasElement.ownerDocument.body;
    await expect(owner).toHaveTextContent(/Checkpoint/);
    // The branch is named in the panel as well as the control: "committed
    // where" is the question somebody has the moment they notice this is not
    // a database.
    await expect(owner).toHaveTextContent(/main/);
  },
};

/**
 * A design that lives in Postgres renders NOTHING here.
 *
 * Invariant 12's interim clause — a design has exactly one home at a time —
 * showing up as an absent component rather than as a rule somebody remembers.
 * Exactly one sink runs, and this is the one that knows which.
 */
export const NotInARepository: Story = {
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "flex items-center justify-end border border-border bg-card p-3",
    }),
  ],
  play: async ({ canvas }) => {
    expect(canvas.queryByRole("button")).toBeNull();
  },
};
