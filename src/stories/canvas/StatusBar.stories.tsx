import { expect, userEvent, waitFor, within } from "storybook/test";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { StatusBar } from "@/components/canvas/status-bar";

import { canvasHarness, designScene, localDesignScene, repositoryDesignScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The strip along the bottom: where this document is, and what is wrong with it.
 *
 * **An editor's status bar, and the marks are borrowed rather than invented.**
 * A `*` after a branch name means "there is something here you have not
 * committed" to anyone who has used one, and `↑1` means "a commit that has not
 * travelled" — two marks for the two axes Phase 32 split apart. They replaced a
 * sentence that fused them: a design with uncommitted edits AND an unpushed
 * commit read as "Uncommitted", and the unpushed commit was invisible behind it.
 * `docs/MILESTONE-33.md`
 *
 * These cover the half a unit test cannot — that each mark actually appears on
 * the state it is about, that the counts open the panel they promise, and that
 * the whole bar is absent for a design living in Postgres.
 *
 * **Each story gets its own workspace**, because a working copy is a real git
 * repository in IndexedDB: one that commits would otherwise leave its commit
 * behind for whatever mounts next.
 */
const meta = {
  title: "Canvas/StatusBar",
  component: StatusBar,
  tags: ["autodocs"],
  /**
   * The provider only. Every story brings its OWN canvas, because each needs a
   * different workspace — and a `canvasHarness` here would wrap them, nesting a
   * second `CanvasProviders` around the one the story supplies and leaving two
   * bindings writing to two working copies.
   */
  decorators: [(Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>],
} satisfies Meta<typeof StatusBar>;

export default meta;

/**
 * A canvas over a repository-backed design, in a workspace of this story's own.
 *
 * The workspace name is per story because a working copy is a real git
 * repository in IndexedDB: one story committing would otherwise leave its
 * commit behind for whatever mounts next, and `Clean` would stop being clean.
 */
const inWorkspace = (workspaceId: string, className = "w-full") =>
  canvasHarness({
    scene: repositoryDesignScene(workspaceId),
    className: `${className} border border-border`,
  });

type Story = StoryObj<typeof meta>;

/** The branch, the counts, and the commit it was last seen at. Nothing pending. */
export const Clean: Story = {
  decorators: [inWorkspace("story-status-clean")],
  play: async ({ canvas }) => {
    const branch = await canvas.findByRole("button", { name: /pushed — main/i });

    // No `*`: the tree is the last commit. The seed derives the file from the
    // fixture, so a working copy opens clean rather than showing a diff nobody
    // made.
    await waitFor(() => {
      expect(branch).toHaveTextContent(/^main$/);
    });
  },
};

/**
 * An edit that has not been committed, said the way an editor says it.
 *
 * The mark is on the BRANCH rather than in a word of its own, which is what
 * leaves the space beside it free to say whether the work has travelled.
 */
export const Uncommitted: Story = {
  decorators: [inWorkspace("story-status-uncommitted")],
  play: async ({ canvas }) => {
    const branch = await canvas.findByRole("button", { name: /— main$/i });
    await editUntilDirty(branch);
    expect(branch).toHaveTextContent(/^main\*$/);

    // The working copy is real and open: no failure item beside the branch.
    // A half-created repository also shows a dirty tree, so a  on its own
    // would pass for the wrong reason — which is what it did until `Buffer`
    // reached this bundler.
    expect(canvas.queryByRole("button", { name: /cannot reach/i })).toBeNull();
  },
};

/**
 * A commit that has not reached the remote, and the control that retries it.
 *
 * **The state that had no action attached to it before.** `commit` was the only
 * caller of the write path and it returns early when there is nothing to
 * commit, so a push that failed could be retried only by inventing an edit.
 * Storybook has no provider behind the Server Action, so every push fails here
 * — which is exactly the situation this mark exists for.
 */
export const Unpushed: Story = {
  decorators: [inWorkspace("story-status-unpushed")],
  play: async ({ canvas, canvasElement }) => {
    const branch = await canvas.findByRole("button", { name: /— main$/i });
    await editUntilDirty(branch);

    // The popover is portalled, so it is outside `canvas` — queried on the
    // document instead, by the name a person would read.
    await userEvent.click(branch);
    const owner = within(canvasElement.ownerDocument.body);
    await userEvent.click(await owner.findByRole("button", { name: /^commit$/i }));

    /*
     * The commit is local and real; only the push failed. Two items, because
     * they are two facts: `↑ 1` is how much is stranded, and the words beside
     * it are why. Pressing the count sends it again with no edit in between,
     * which is the thing that had no control at all before.
     */
    await waitFor(
      () => {
        expect(canvas.getByRole("button", { name: /push 1 commit/i })).toBeVisible();
      },
      { timeout: 8000 },
    );

    // And the reason beside it, which is a separate item because it answers a
    // separate question. Storybook has no provider behind the Server Action,
    // so what a real one would say is a network sentence; here it is whatever
    // the absent one said.
    await waitFor(() => {
      // Anchored: the branch item's own accessible name carries the state
      // word too, so an unanchored match finds both.
      expect(canvas.getByRole("button", { name: /^cannot reach the repository$/i })).toBeVisible();
    });
  },
};

/**
 * A repository with nowhere to push says so, and offers somewhere.
 *
 * **Not `unpushed`**, which reads "committed here, and nowhere else" — a step
 * on the way somewhere. With no remote there is no somewhere, so it takes the
 * loud tone and the mark the workspace surface uses, and the panel offers
 * publishing instead of a push that would do nothing.
 */
export const NoRemote: Story = {
  decorators: [
    canvasHarness({
      scene: localDesignScene("story-status-local"),
      className: "w-full border border-border",
    }),
  ],
  play: async ({ canvas, canvasElement }) => {
    const branch = await canvas.findByRole("button", { name: /— main$/i });
    expect(canvas.getByText("No remote")).toBeVisible();

    await userEvent.click(branch);
    const owner = within(canvasElement.ownerDocument.body);

    // The control that would do nothing is not offered; the one that gives the
    // commits somewhere to go is.
    await expect(
      await owner.findByRole("button", { name: /publish to a repository/i }),
    ).toBeVisible();
    expect(owner.queryByRole("button", { name: /^push /i })).toBeNull();
  },
};

/**
 * Errors and warnings, and the panel they open.
 *
 * **Both are shown at zero**, which is the one place this bar deliberately does
 * not go quiet: `⊗ 0 ⚠ 0` says the design has been checked and nothing fired,
 * where an empty slot is indistinguishable from a tool that has not looked.
 */
export const IssueCountsOpenThePanel: Story = {
  decorators: [inWorkspace("story-status-issues", "flex w-full flex-col")],
  render: () => (
    <>
      <BottomPanel />
      <StatusBar />
    </>
  ),
  play: async ({ canvas }) => {
    const counts = await canvas.findByRole("button", { name: /errors,.*warnings — open Issues/i });

    // The panel arrives on Timeline, which is what the workspace has always
    // done. Pressing the counts is the same control an editor puts in the same
    // place, and a number that looks pressable and is not is worse than none.
    expect(canvas.getByRole("tab", { name: /timeline/i })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(counts);
    await waitFor(() => {
      expect(canvas.getByRole("tab", { name: /issues/i })).toHaveAttribute("aria-selected", "true");
    });
  },
};

/**
 * A design that lives in Postgres shows no branch and no counts of its own.
 *
 * Invariant 12's interim clause — a design has exactly one home at a time —
 * showing up as an absent item rather than as a rule somebody remembers. The
 * issue counts stay, because findings are not a repository's business.
 */
export const NotInARepository: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: "w-full border border-border" })],
  play: async ({ canvas }) => {
    expect(canvas.queryByRole("button", { name: /— main/i })).toBeNull();
    expect(canvas.getByRole("button", { name: /open Issues/i })).toBeVisible();
  },
};

/**
 * Edit the document until the working tree says so.
 *
 * **Dispatched inside the wait, and that is the point rather than a workaround.**
 * A working copy WINS on open: the tree is read first and the store adopts it,
 * because a reload must give you back what you were editing rather than the
 * server's copy — the defect `docs/MILESTONE-32.md` records at length. So an
 * edit made before the copy has been read is reverted, correctly, and the only
 * way for a story to make a dirty tree is to keep editing until one exists.
 *
 * The dispatch is idempotent: once the value is 7 it is a no-op, so this settles
 * the moment the working copy is open rather than piling up commands.
 */
const editUntilDirty = async (branch: HTMLElement) => {
  await waitFor(
    () => {
      const store = window.designStore;
      const nodeId = store?.getState().design.nodes[0]?.id;
      if (store && nodeId !== undefined) {
        store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
      }
      expect(branch).toHaveTextContent(/\*$/);
    },
    { timeout: 8000 },
  );
};
