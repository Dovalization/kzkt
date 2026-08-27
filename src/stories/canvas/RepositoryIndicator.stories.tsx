import { expect } from "storybook/test";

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
    await expect(canvas.getByLabelText(/pushed — main/i)).toBeVisible();
  },
};

/**
 * Nothing here writes, and that is the assertion.
 *
 * **This story used to open a popover and commit from it.** Every control was
 * behind a status-bar item, which is why the component reached 641 lines: a
 * status bar is where a control goes when there is nowhere else. Phase 38.5
 * gave uncommitted work a tab and the controls went with it, including the push
 * the `↑N` mark used to perform. `docs/MILESTONE-38.5.md`
 *
 * A mark that is a `<span>` rather than a `<button>` is the mechanical version
 * of that, and `StatusItem` already drew the distinction — it renders one or
 * the other depending on whether it was given an `onClick`.
 */
export const NothingHereWrites: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText(/pushed — main/i)).toBeVisible();

    // Not a queryByRole on one name: the claim is about the whole component,
    // and a control added later would slip past a check for a specific one.
    await expect(canvas.queryAllByRole("button")).toHaveLength(0);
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
