import type { ReplayedOntoTheirs, TakenTheirs } from "./conflict-resolution";
import type { DraftCommitMessage } from "@/git-provider/commit-message";

/** What a repository-backed design can be asked to DO. Nothing here reaches a network: this file is a type. */
export interface RepositoryActions {
  /** Commit the working tree and push it, with a message somebody wrote. `true` when the work reached the REMOTE. */
  commit(message: string): Promise<boolean>;
  /** Send every commit the remote has not seen. `true` when the branch is up there with nothing left behind. */
  push(): Promise<boolean>;
  /**
   * Ask the remote what it holds, then take it if there is nothing to lose.
   *
   * The answer says what a caller should tell somebody, because "nothing happened" has three meanings that
   * must not look alike: already current, diverged with the conflict dialog open to say so, and refused
   * with no dialog, because the version of the remote cannot be read. `failure` on the snapshot carries
   * the reason for the last two.
   */
  sync(): Promise<"current" | "updated" | "diverged" | "refused" | "unreachable">;
  /**
   * Take the remote's version of this design, on a branch that diverged. It is refused over a dirty tree,
   * because the reset overwrites the files, and `undefined` is that refusal.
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
   * Keep this copy's version on a branch of its own. Named from the BRANCH (`main` becomes `main-local`),
   * because in a conflict the work is already committed. It does not push. Returns the name it used.
   */
  keepMine(): Promise<string | undefined>;
  /** Take theirs, then replay this session's edits onto it, then commit. */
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
  /** Everything in this repository, as a file somebody can `git clone`. `undefined` before the first commit. */
  bundle(): Promise<Uint8Array | undefined>;
}
