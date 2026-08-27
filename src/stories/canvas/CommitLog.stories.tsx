import { expect, userEvent, waitFor, within } from "storybook/test";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CommitLog } from "@/components/canvas/commit-log";
import { StatusBar } from "@/components/canvas/status-bar";
import { commits } from "@/workspace/storage/history";
import { markCommitPushed, openWorkingCopy } from "@/workspace/storage/working-copy";

import { canvasHarness, repositoryDesignScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * What this design's repository holds, and what each commit did to the numbers.
 *
 * **The surface that was missing rather than untidy.** `workspace/storage/history.ts`
 * has exported `commits` since Phase 32 with nothing reading it — a
 * repository-backed design could be committed to, pushed, branched and reverted
 * and never show any of it. `docs/MILESTONE-37.md`
 *
 * These cover the half a unit test cannot: that the log is read off a real
 * repository in IndexedDB, that selecting a commit says what it changed AND
 * what that did, and that a commit with nothing before it says so rather than
 * rendering the whole design as additions.
 *
 * **Each story gets its own workspace**, because a working copy is a real git
 * repository in IndexedDB: one that commits would otherwise leave its commit
 * behind for whatever mounts next.
 *
 * **One state is verified in a browser rather than storied, and here is why.**
 * A commit that predates the design being read — the blob is simply not there,
 * because a repository holds many designs — needs a repository whose early
 * commits lack a file its later ones have. The harness seeds one design into
 * one repository, so constructing that here would mean building a second
 * fixture repository for a single assertion. It was found by opening a merged
 * repository in the app on 2026-08-26, where the first version of this panel sat
 * on "Reading it…" for ever, and it is fixed and confirmed there.
 */
const meta = {
  title: "Canvas/CommitLog",
  component: CommitLog,
  tags: ["autodocs"],
  decorators: [(Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>],
} satisfies Meta<typeof CommitLog>;

export default meta;

const inWorkspace = (workspaceId: string) =>
  canvasHarness({
    scene: repositoryDesignScene(workspaceId),
    className: "flex w-full flex-col border border-border",
  });

type Story = StoryObj<typeof meta>;

/** A sha shaped like a real one, and not equal to any local oid. */
const REMOTE_SHA = "c0ffee0000000000000000000000000000000abc";

/**
 * A working copy opens with one entry in it, and it is not a commit.
 *
 * `openWorkingCopy` writes a snapshot of what the remote held as the root of
 * local history, because the remote's real objects cannot be obtained — the
 * four checks are in `docs/BROWSER-GIT.md`. **It reads as a base rather than as
 * a commit**, with no author, because nobody wrote it: listing `kzkt` as the
 * author of a commit puts something in a person's history they did not do.
 */
export const OpenedFromARemote: Story = {
  decorators: [inWorkspace("story-commits-opened")],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await canvas.findByRole("tab", { name: /history/i });
    await userEvent.click(canvas.getByRole("tab", { name: /history/i }));

    await waitFor(
      () => {
        expect(canvas.getByRole("button", { name: /opened from the repository/i })).toBeVisible();
      },
      { timeout: 8000 },
    );
  },
};

/**
 * A commit with nothing before it shows where the numbers started.
 *
 * **This is the phase's own open question answered on screen.** A repository's
 * first commit is not a change to anything, and rendering a whole design as
 * additions buries the one useful reading. It says so instead, and still solves.
 */
export const TheFirstCommitHasNothingBeforeIt: Story = {
  decorators: [inWorkspace("story-commits-first")],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /history/i }));

    const first = await canvas.findByRole(
      "button",
      { name: /opened from the repository/i },
      { timeout: 8000 },
    );
    await userEvent.click(first);

    await waitFor(() => {
      expect(canvas.getByText(/nothing before it/i)).toBeVisible();
    });

    // Still solved: where the numbers started is the useful half of a commit
    // that changed nothing, because there was nothing to change.
    expect(canvas.getByText("p99")).toBeVisible();
  },
};

/**
 * A commit made here says what it changed, and what that did to the numbers.
 *
 * The whole claim of the tab in one story: a message tells you what somebody
 * meant, a diff tells you what moved, and the solve tells you whether it
 * helped. Only this surface can answer all three.
 */
export const ACommitSaysWhatItDid: Story = {
  decorators: [inWorkspace("story-commits-made")],
  // Both, because committing is the status bar's since Phase 38.5 and the log
  // it lands in is the panel's — this story is about the two agreeing.
  render: () => (
    <>
      <BottomPanel />
      <StatusBar />
    </>
  ),
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /history/i }));
    await canvas.findByRole("button", { name: /opened from the repository/i }, { timeout: 8000 });

    const gitItem = await canvas.findByRole("button", { name: /— main/i });

    /*
     * Edit until the WORKING TREE says so, not until the store does.
     *
     * The store is satisfied by the first dispatch and the working-copy write
     * lands after it, so asserting on `replicas` leaves a window where the
     * panel is open, the control is there, and `changes` is still empty — and
     * a commit form over an empty tree renders nothing at all. The `*` on the
     * branch is the first observable sign a file actually changed.
     *
     * Slowly, too: every dispatch is an autosave and an IndexedDB write, and at
     * `waitFor`'s default poll the backlog outlives the test.
     */
    await waitFor(
      () => {
        const store = window.designStore;
        const nodeId = store?.getState().design.nodes[0]?.id;
        if (store && nodeId !== undefined) {
          store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 9 }, "scaled it to 9");
        }
        expect(gitItem).toHaveTextContent(/\*/);
      },
      { timeout: 15000, interval: 500 },
    );

    await userEvent.click(gitItem);

    /*
     * One press opens the panel expanded; the button inside commits. Phase
     * 38.5 put the message behind the control that uses it — a
     * form for work that does not exist was the tallest thing on a panel that
     * is usually idle.
     */
    // Portalled, so it is outside the story root — queried on the document.
    const owner = within(canvasElement.ownerDocument.body);
    await userEvent.click(await owner.findByRole("button", { name: /^commit on /i }));

    /*
     * The commit lands locally even though the push fails — Storybook has no
     * provider behind the Server Action — which is exactly the state this tab
     * exists to make visible.
     */
    const made = await canvas.findByRole("button", { name: /scaled it to 9/i }, { timeout: 10000 });
    await userEvent.click(made);

    await waitFor(() => {
      expect(canvas.getByText(/×1 → ×9|replicas/i)).toBeVisible();
    });
  },
};

/**
 * A scenario has no repository, so it has no tab.
 *
 * Two tabs rather than three, and the absence is the same rule the status bar
 * follows: `useRepositoryBinding` answers `null`, and a surface about a
 * repository does not render for a document that has none.
 *
 * **A scenario rather than a repository-less design**, which is the only such
 * document left: Phase 35 made every design repository-backed, so
 * `designScene()` on its own now describes a state the app cannot reach.
 */
export const AScenarioHasNoCommits: Story = {
  decorators: [
    canvasHarness({
      scene: scenarioScene(),
      className: "flex w-full flex-col border border-border",
    }),
  ],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await canvas.findByRole("tab", { name: /issues/i });
    expect(canvas.queryByRole("tab", { name: /history/i })).toBeNull();
  },
};

/**
 * A commit that has landed names the sha the REMOTE gave it.
 *
 * **The one true sha this app can show, and the reason the column is not the
 * local oid.** `docs/BROWSER-GIT.md` settles by experiment that a local oid
 * cannot be made to equal the sha that lands: git hashes a timezone offset that
 * GitHub's JSON APIs normalise away, and its wire protocol sends no CORS
 * headers, so the remote's real objects are unreachable from a browser. What IS
 * knowable is the pairing, because a push answers with it.
 *
 * **Storied rather than browser-verified, deliberately.** Showing this in the
 * app needs a real push to a real provider, so the state nobody can see without
 * one is exactly the state that belongs here — and the empty column beside it
 * is the honest rendering of a commit that has not been pushed.
 */
export const APushedCommitNamesItsRemoteSha: Story = {
  decorators: [inWorkspace("story-commits-pushed")],
  render: () => <BottomPanel />,
  loaders: [
    async () => {
      // The working copy is opened HERE rather than left to the binding, so
      // the root commit's oid is in hand to pair with a remote sha. Mounting
      // finds it already created and reads the pairing off the ref.
      const scene = repositoryDesignScene("story-commits-pushed");
      if (scene.name !== "design" || !scene.design.repository) return {};
      const { repositoryId, workspaceId, designPath, remote } = scene.design.repository;
      if (!remote) return {};

      await openWorkingCopy(workspaceId, repositoryId, remote.branch, {
        sha: remote.headSha,
        files: [{ path: designPath, text: remote.text }],
      });

      const [root] = await commits(workspaceId, repositoryId);
      if (root) await markCommitPushed(workspaceId, repositoryId, root.oid, REMOTE_SHA);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /history/i }));

    const row = await canvas.findByRole(
      "button",
      { name: /opened from the repository/i },
      { timeout: 8000 },
    );

    // The REMOTE's sha, short — not the local oid, which is a different value
    // and would be wrong everywhere except in this browser.
    await expect(within(row).getByText(REMOTE_SHA.slice(0, 7))).toBeVisible();
  },
};
