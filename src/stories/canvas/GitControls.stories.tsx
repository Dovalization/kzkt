import { expect, userEvent, within } from "storybook/test";

import { GitControls } from "@/components/canvas/git-controls";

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
  title: "Canvas/GitControls",
  component: GitControls,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: repositoryDesignScene(),
      className: "flex items-center justify-end border border-border bg-card p-3",
    }),
  ],
} satisfies Meta<typeof GitControls>;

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
 * One item, and pressing it is how you reach every git action.
 *
 * **This story asserted the opposite twice, and both were right at the time.**
 * It first opened a popover and committed from it; Step 2 moved every control
 * into the panel and it became "nothing here writes", asserting zero buttons.
 * Then a control row above the log turned out to state the branch a second time
 * and to charge a clean design a row for controls it could not use, so the
 * actions came back here — one item now rather than a strip, with the commit
 * log holding the panel. `docs/MILESTONE-38.5.md`
 *
 * What is pinned is the shape rather than the position: ONE control, opening
 * onto the actions. A second bar item appearing beside it is the drift this
 * catches.
 */
export const OneDoorToEverything: Story = {
  play: async ({ canvas, canvasElement }) => {
    const trigger = await canvas.findByRole("button", { name: /pushed — main/i });
    expect(canvas.getAllByRole("button")).toHaveLength(1);

    await userEvent.click(trigger);

    // Portalled, so it is outside `canvas` — queried on the document by the
    // names a person would read.
    const owner = within(canvasElement.ownerDocument.body);
    await expect(await owner.findByRole("button", { name: /create branch/i })).toBeVisible();
    await expect(await owner.findByRole("button", { name: /download bundle/i })).toBeVisible();

    // No Branches disclosure, and that is the assertion rather than an
    // omission: this scene has one branch, and a control offering a choice
    // between one thing is one the panel does not draw.
    expect(owner.queryByRole("button", { name: /branches/i })).toBeNull();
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
