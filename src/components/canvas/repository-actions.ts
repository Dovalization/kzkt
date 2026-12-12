import type { ReplayedOntoTheirs, TakenTheirs } from "./conflict-resolution";
import type { DraftCommitMessage } from "@/git-provider/commit-message";

/**
 * What a repository-backed design can be asked to DO.
 *
 * **Declared once because it was declared twice.** `RepositoryBinding` is the
 * object `bindRepository` returns and `BoundRepository` is what a component
 * receives through context; they differ by four lifecycle members on one side
 * and two pieces of state on the other, and the twelve actions between them
 * were written out in full in both files, docstrings and all. Adding a return
 * value to `commit` and `push` meant editing the same sentence in two places —
 * which is the drift this file exists to make impossible.
 *
 * **A module of this name existed once and did something else.** It was the
 * read-through port — `readRemoteDesign` and its neighbours — and Phase 39.5
 * deleted it when the working copy became a real clone, so the name is free.
 * Nothing here reaches a network: this file is a type and no more.
 * Phase 39 has the correction that records the deletion.
 *
 * The docs below are the binding's, which were the fuller pair. Two of them
 * arrive here repaired: `commit` and `push` each carried a full docstring AND a
 * one-line replacement stacked above the signature, because
 * `repository-binding.ts` sat on the 1000-line budget and the cheapest way
 * under it was to shorten a comment. TypeScript reads the last one, so the
 * reasoning was orphaned rather than removed — which is the argument for
 * splitting a file rather than trimming it.
 */
export interface RepositoryActions {
  /**
   * Commit the working tree and push it, with a message somebody wrote.
   * `true` when the work reached the REMOTE, which is what a caller acts on.
   *
   * **Still one gesture, and Phase 33 did not split it.** A local commit nobody
   * pushed is work that lives in one browser — the milestone's own risk section
   * — and offering "commit" without "push" would make that the default outcome
   * of the most common action. What changed is that push exists on its OWN as
   * well, which costs that argument nothing: the risk was push being optional,
   * not push being nameable. Phase 33
   */
  commit(message: string): Promise<boolean>;
  /**
   * Send every commit the remote has not seen, and stop at the first refusal.
   * `true` when the branch is up there with nothing left behind.
   *
   * The action of the `ahead` state had no way to reach before: `commit` was the only
   * caller of the write path and it returns early when there is nothing to
   * commit, so a push that failed could only be retried by inventing an edit.
   */
  push(): Promise<boolean>;
  /**
   * Ask the remote what it holds, then take it if there is nothing to lose.
   *
   * **`pull` with the fetch attached.** `pull` takes bytes somebody already
   * has, which was fine while the only caller was the page handing over what it
   * had read on load — and is exactly why pulling could not be a BUTTON. This
   * is the same reconcile behind a request.
   *
   * The answer says what a caller should tell somebody, because "nothing
   * happened" has three meanings that must not look alike: already current,
   * diverged with the conflict dialog open to say so, and refused with no
   * dialog, because the remote's version cannot be read. `failure` on the
   * snapshot carries the reason for the last two. Phase 53
   */
  sync(): Promise<"current" | "updated" | "diverged" | "refused" | "unreachable">;
  /**
   * Take the remote's version of this design, on a branch that diverged.
   *
   * **A reset, and a commit only this browser has survives it.** Taking theirs
   * is `git reset --hard origin/<branch>`, which is what it always meant and
   * what git calls it. Before the reset, the commit that only this browser
   * has goes to a local branch named `<branch>-mine-<sha>`, and the answer
   * names it. It is refused over a dirty tree, because the reset overwrites
   * the files. `undefined` is that refusal. Phase 39, Phase 53
   */
  takeTheirs(): Promise<TakenTheirs | undefined>;
  /**
   * Push a branch that HEAD is not on, for the backup a reset left behind.
   *
   * `push()` sends the branch the board is on. The backup is the one branch
   * somebody pushes without moving onto it.
   */
  sendBranch(name: string): Promise<boolean>;
  /**
   * Keep this copy's version on a branch of its own, and push it there.
   *
   * Named from the BRANCH — `main` becomes `main-local` — because in a conflict
   * the work is already committed, so the commit-subject rule the Branch button
   * uses has no draft to derive from. Returns the name it used.
   */
  keepMine(): Promise<string | undefined>;
  /**
   * Take theirs, then replay this session's edits onto it, then commit.
   *
   * **The composition of the other two answers rather than a third
   * mechanism**, and the order is the whole of it: committing the replayed
   * document WITHOUT taking theirs first would silently drop the remote's
   * change while claiming to have merged it.
   *
   * **Only offered when there is something to replay.** With a merge base the
   * edits come from `toChangeset`, which survives a reload because it is read
   * out of the repository; without one it falls back to the store's pending
   * history, which a reload empties. Replaying nothing onto theirs IS
   * take-theirs, and would report `0 replayed, 0 dropped` while discarding a
   * version somebody chose to keep. `hasReplayable` is what the caller checks
   * first. Phase 39
   */
  replayOntoTheirs(): Promise<ReplayedOntoTheirs | undefined>;
  /** Whether there is anything for `replayOntoTheirs` to carry across. */
  hasReplayable(): boolean;
  /** The message a commit dialog opens with, drafted from what was done. */
  draftMessage(): DraftCommitMessage;
  /** Move to an existing branch, rewriting the working tree to match it. */
  switchTo(name: string): Promise<void>;
  /**
   * Create a branch and move onto it.
   *
   * From HEAD by default, which carries uncommitted work along. Naming another
   * `from` makes it a checkout, so it needs a clean tree — see `refs.ts`.
   */
  startBranch(name: string, from?: string): Promise<void>;
  /**
   * Delete a branch, taking any commits only it has with it.
   *
   * Refuses the branch HEAD is on, the way git does — see `refs.ts`. The
   * caller confirms first: a local branch's commits may exist nowhere else.
   */
  dropBranch(name: string): Promise<boolean>;
  /**
   * Everything in this repository, as a file somebody can `git clone`.
   *
   * The escape hatch, and the answer to both risks Phase 32
   * names: a browser can evict storage, and local work does not follow you to
   * another machine. `undefined` before the first commit — there is nothing to
   * carry, and `git` refuses an empty bundle rather than writing a useless one.
   */
  bundle(): Promise<Uint8Array | undefined>;
}
