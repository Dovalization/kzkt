import { createBranch, listBranches } from "@/workspace/storage/branches";
import { commit } from "@/workspace/storage/history";
import { fastForward } from "@/workspace/storage/working-copy";

import type { RepositoryId } from "@/workspace/repository";
import type { CommitAuthor } from "@/workspace/storage/history";

/**
 * The three answers to a branch that moved under work that is still here.
 *
 * **Lifted out of `repository-binding.ts` when that file hit its line budget,
 * and it is the right seam rather than the convenient one.** Everything else in
 * the binding maintains a RELATIONSHIP that holds continuously — the tree stays
 * current, the state stays known. This is the opposite: three things somebody
 * chooses between, once, at a moment when the relationship has broken. It also
 * makes the phase's core testable without a binding.
 *
 * There is no merge here and cannot be — the working copy's history is
 * snapshots and a push replays commits under new shas, so the two lines share
 * no commit by construction. What there is instead is two complete designs.
 * `docs/MILESTONE-39.md`
 */

/**
 * What a replay commit says it did.
 *
 * Names the COUNT rather than the edits, because the edits are already in the
 * log this replayed and a message that lists them twice is a message nobody
 * reads. What it has to say is that this commit is a reconciliation.
 */
const replayMessage = (replayed: number): string =>
  `Replay ${replayed === 1 ? "1 edit" : `${replayed.toString()} edits`} onto the remote's version`;

/**
 * Everything the answers need from the binding, named rather than closed over.
 *
 * The reads are functions because they are LIVE — `at` is mutable state the
 * binding owns, and a snapshot taken when this factory ran would be stale by
 * the time somebody presses a button.
 */
export interface ConflictContext {
  workspaceId: string;
  repositoryId: RepositoryId;
  designPath: string;
  author: CommitAuthor;
  hasRemote: boolean;
  branch: () => string;
  diverged: () => { sha: string; text: string } | undefined;
  /** Uncommitted work, which is the only thing taking theirs would destroy. */
  isDirty: () => boolean;
  hasReplayable: () => boolean;
  /**
   * Put the working tree's design back on the board.
   *
   * **The document never crosses this boundary**, which is deliberate and not
   * only tidy: `Design` reaches here through two module paths — the package's
   * own `exports` and the tsconfig path map — and TypeScript reads them as
   * unrelated types with the same name. Handing the binding a verb instead of
   * a value makes that unrepresentable, and says the true thing: this module
   * orchestrates git and asks somebody else to move the document.
   */
  reloadFromDisk: () => Promise<void>;
  /** Replay this session's edits onto the given design text, reporting both. */
  replayOnto: (text: string) => { replayed: string[]; dropped: string[] } | undefined;
  enqueue: (work: () => Promise<void>) => Promise<void>;
  clearDivergence: () => void;
  refresh: () => Promise<void>;
  sendUnpushed: () => Promise<void>;
  refreshRemoteBranches: () => void;
}

export interface ConflictAnswers {
  takeTheirs: () => Promise<boolean>;
  keepMine: () => Promise<string | undefined>;
  replayOntoTheirs: () => Promise<{ replayed: string[]; dropped: string[] } | undefined>;
}

export const conflictAnswers = (context: ConflictContext): ConflictAnswers => {
  const {
    workspaceId,
    repositoryId,
    designPath,
    author,
    hasRemote,
    branch,
    diverged,
    isDirty,
    reloadFromDisk,
    replayOnto,
    enqueue,
    clearDivergence,
    refresh,
    sendUnpushed,
    refreshRemoteBranches,
  } = context;

  return {
    async takeTheirs() {
      const taken = diverged();
      if (!hasRemote || taken === undefined) return false;
      // The one thing it would destroy. Refused rather than confirmed — see
      // the module note.
      if (isDirty()) return false;

      await enqueue(async () => {
        await fastForward(workspaceId, repositoryId, branch(), {
          sha: taken.sha,
          files: [{ path: designPath, text: taken.text }],
        });
        clearDivergence();
        await refresh();
      });

      // The board follows the file, or the canvas would still be showing the
      // version that was just replaced.
      await reloadFromDisk();

      return true;
    },

    async keepMine() {
      if (!hasRemote) return undefined;

      const used = new Set(await listBranches(workspaceId, repositoryId));
      const stem = `${branch()}-local`;
      /*
       * `-2`, `-3`, and so on. A name that collides is not an error to report:
       * somebody who has been here before is exactly who reaches this twice.
       */
      const name =
        [
          stem,
          ...Array.from({ length: 99 }, (_, index) => `${stem}-${(index + 2).toString()}`),
        ].find((each) => !used.has(each)) ?? stem;

      await enqueue(async () => {
        await createBranch(workspaceId, repositoryId, name);
        clearDivergence();
        await refresh();
      });

      // The point of keeping is that the work survives somewhere, and a
      // local-only branch survives in one browser. `docs/MILESTONE-39.md`
      await sendUnpushed();
      void refreshRemoteBranches();

      return name;
    },

    async replayOntoTheirs() {
      const taken = diverged();
      if (taken === undefined || isDirty()) return undefined;

      // Theirs FIRST, at the git level, so the tracking base moves and the
      // commit below builds on the remote's line rather than the old one.
      await enqueue(async () => {
        await fastForward(workspaceId, repositoryId, branch(), {
          sha: taken.sha,
          files: [{ path: designPath, text: taken.text }],
        });
      });

      const outcome = replayOnto(taken.text);
      if (!outcome) return undefined;

      /*
       * The store's subscription writes the file, and it is enqueued — so this
       * has to queue behind it or the commit finds a tree the replay has not
       * reached yet.
       */
      await enqueue(async () => {
        await commit(workspaceId, repositoryId, replayMessage(outcome.replayed.length), author);
        clearDivergence();
        await refresh();
      });

      return { replayed: outcome.replayed, dropped: outcome.dropped };
    },
  };
};
