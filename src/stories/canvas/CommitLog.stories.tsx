import { expect, userEvent, waitFor, within } from "storybook/test";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CommitLog } from "@/components/canvas/commit-log";
import { StatusBar } from "@/components/canvas/status-bar";
import { commit } from "@/workspace/storage/history";
import { writeFile } from "@/workspace/storage/working-tree";

import { asCloned } from "../as-cloned";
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

/**
 * Put a clone on disk before the board mounts over it.
 *
 * Opening a design clones, and Storybook serves no proxy route — so the story
 * arrives as a returning visitor does, with the repository already here.
 * `src/stories/as-cloned.ts` has the argument for seeding rather than stubbing.
 */
const seeded = (workspaceId: string) => async () => {
  const scene = repositoryDesignScene(workspaceId);
  if (scene.name !== "design" || !scene.design.repository) return {};

  const { repositoryId, designPath, remote } = scene.design.repository;
  if (!remote) return {};

  const oid = await asCloned(
    workspaceId,
    repositoryId,
    remote.branch,
    designPath,
    remote.text,
    remote.projectPath,
  );
  return { oid };
};

/** What the seeded commit is called, which is what its row reads. */
const ROOT_ROW = /add checkout/i;

type Story = StoryObj<typeof meta>;

/**
 * A working copy opens with the repository's own history in it.
 *
 * **This story used to be about a commit nobody wrote.** Opening wrote a
 * snapshot of what the remote held as a synthetic root, because
 * `docs/BROWSER-GIT.md` had established the remote's real objects were
 * unreachable from a browser — so the row rendered as a base rather than a
 * commit, authored by `kzkt`, with an apology in its message body. Phase 39.5
 * made the working copy a clone: every row is a commit somebody made, under
 * their own name. `docs/MILESTONE-39.5.md`
 */
export const OpenedFromARemote: Story = {
  decorators: [inWorkspace("story-commits-opened")],
  loaders: [seeded("story-commits-opened")],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await canvas.findByRole("tab", { name: /history/i });
    await userEvent.click(canvas.getByRole("tab", { name: /history/i }));

    await waitFor(
      () => {
        expect(canvas.getByRole("button", { name: ROOT_ROW })).toBeVisible();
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
  loaders: [seeded("story-commits-first")],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /history/i }));

    const first = await canvas.findByRole("button", { name: ROOT_ROW }, { timeout: 8000 });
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
  loaders: [seeded("story-commits-made")],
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
    await canvas.findByRole("button", { name: ROOT_ROW }, { timeout: 8000 });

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
 * A commit the remote has, beside one it does not.
 *
 * **This story used to be called `APushedCommitNamesItsRemoteSha`, and the name
 * was the claim.** A local oid could not be made to equal the sha that landed —
 * git hashes a timezone offset GitHub's JSON APIs normalise away — so the app
 * kept a pairing table and the column showed the remote's answer for commits
 * that had one, and nothing for the rest. A push sends a packfile now, so the
 * oid IS the sha and the column can always be filled.
 *
 * What the column distinguishes instead is whether the remote HAS the commit,
 * which is the fact a reader of this list actually needs: a commit that exists
 * in one browser is a different thing from one on a server.
 */
export const ACommitTheRemoteHasNotSeen: Story = {
  decorators: [inWorkspace("story-commits-pushed")],
  loaders: [
    async () => {
      const scene = repositoryDesignScene("story-commits-pushed");
      if (scene.name !== "design" || !scene.design.repository) return {};
      const { repositoryId, workspaceId, designPath, remote } = scene.design.repository;
      if (!remote) return {};

      await asCloned(
        workspaceId,
        repositoryId,
        remote.branch,
        designPath,
        remote.text,
        remote.projectPath,
      );

      // A second commit, which the tracking ref is NOT moved to: work that has
      // been made here and has not travelled.
      await writeFile(workspaceId, repositoryId, designPath, `${remote.text}# edited\n`);
      await commit(workspaceId, repositoryId, "raise checkout capacity", {
        name: "Ada Lovelace",
        email: "ada@example.com",
      });
      return {};
    },
  ],
  render: () => <BottomPanel />,
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /history/i }));

    const unpushed = await canvas.findByRole(
      "button",
      { name: /raise checkout capacity/i },
      { timeout: 8000 },
    );
    const landed = await canvas.findByRole("button", { name: ROOT_ROW }, { timeout: 8000 });

    // Both name a sha, because both shas are real. Only one of them is on a
    // server, and the column says which by tone rather than by absence.
    await expect(within(unpushed).getByText(/^[0-9a-f]{7}$/)).toBeVisible();
    await expect(within(landed).getByText(/^[0-9a-f]{7}$/)).toBeVisible();
  },
};
