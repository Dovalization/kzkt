import { expect, userEvent } from "storybook/test";

import { RepositoryIndicator } from "@/components/canvas/repository-indicator";

import { canvasHarness, designScene, repositoryDesignScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Where a design stands with its repository, and the controls that settle it.
 *
 * **The thirty-second commit window this used to justify is gone.** Phase 31
 * committed on a debounce because there was no disk, so the indicator existed to
 * answer "is my work safe yet" — Phase 32 gave it a working tree and deleted the
 * timer, and Phase 33 moved what is left into a status bar along the bottom.
 * `docs/MILESTONE-33.md`
 *
 * What it answers now is two questions rather than one: whether the tree matches
 * its last commit (`main*`), and whether the commits have travelled (`↑1`). The
 * states behind them are decided by `toLocalRepositoryState`, which is pure and
 * exhausted in `tests/workspace/local-repository-state.test.ts`.
 *
 * These stories cover the popover — the thing this component still owns that
 * `StatusBar.stories.tsx` does not: that it opens, that it names the branch a
 * commit will land on, and that it is **absent entirely** for a design living in
 * Postgres.
 */
const meta = {
  title: "Canvas/RepositoryIndicator",
  component: RepositoryIndicator,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: repositoryDesignScene(),
      className: "flex items-center justify-end border border-border bg-card p-3",
    }),
  ],
} satisfies Meta<typeof RepositoryIndicator>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Nothing pending: the working tree is the last commit, and the remote has it.
 *
 * The branch alone, with no `*` and no arrow — everything here is silent until
 * it has something to say, which is `docs/DESIGN.md`'s rule about advisories
 * applied to the frame.
 */
export const Saved: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /pushed — main/i })).toBeVisible();
  },
};

/**
 * Committing, which is the only way a commit happens.
 *
 * Phase 31 called this a checkpoint because it was the escape hatch from a
 * thirty-second debounce — a way to say "make this durable" without waiting.
 * With a working tree there is nothing to escape: saving already happened, and
 * this is somebody deciding the work has a name.
 *
 * The message is drafted from the command log rather than blank — possible only
 * because commands are semantic, which is what Phase 15 bought and Phase 16
 * persisted. A tool whose undo stack was snapshots would have nothing to write
 * here but a timestamp.
 */
export const Committing: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /pushed — main/i }));

    const owner = canvasElement.ownerDocument.body;
    await expect(owner).toHaveTextContent(/Commit/);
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
 * Exactly one save path runs, and this is the one that knows which.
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
