import { commit, head, mergeBase } from "@/workspace/storage/history";
import {
  createBranch,
  keepBranchAt,
  listBranches,
  remoteHeldOids,
  resetToRemoteBranch,
} from "@/workspace/storage/refs";
import { readFileAt } from "@/workspace/storage/working-tree";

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
 * **There is a merge base now, and there is still no text merge.** Phase 39
 * wrote "and cannot be" here, because the working copy's history was snapshots
 * and a push replayed commits under new shas. Phase 39.5 made the copy a clone,
 * so `replayOntoTheirs` can derive what this browser DID rather than replaying
 * what it still remembers doing — and the answers stay three, because a base
 * makes the third one AVAILABLE rather than adding a fourth.
 * Phase 39
 */

/**
 * The design as it stood at the commit two lines last shared.
 *
 * **A conflict's third input, and the one that could not be read before Phase
 * 39.5** — the working copy's history was snapshots and a push replayed commits
 * under new shas, so there was no shared commit to read a file at. It is local
 * and costs no request: the fetch that moved the tracking ref brought the
 * objects with it.
 *
 * `undefined` whenever the answer is not exactly one commit holding exactly one
 * readable file. `mergeBase` says why that is two real cases rather than a
 * defensive check, and the caller is then back to comparing two whole designs —
 * which is what it did for every conflict before a base existed at all.
 *
 * No `Design` crosses this boundary, for the reason `ConflictContext` gives
 * below: bytes in, bytes out.
 */
export const readMergeBase = async (
  where: { workspaceId: string; repositoryId: RepositoryId; designPath: string },
  mine: string | undefined,
  theirs: string,
): Promise<{ sha: string; text: string } | undefined> => {
  if (mine === undefined) return undefined;

  const sha = await mergeBase(where.workspaceId, where.repositoryId, [mine, theirs]);
  if (sha === undefined) return undefined;

  const text = await readFileAt(where.workspaceId, where.repositoryId, sha, where.designPath);
  return text === undefined ? undefined : { sha, text };
};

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
  diverged: () => { sha: string; text: string; base?: { sha: string; text: string } } | undefined;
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
  /**
   * Replay this copy's edits onto the given design text, reporting both.
   *
   * The base is what those edits are derived FROM when there is one, and the
   * session's command log is the fallback when there is not — which is the
   * difference between an answer that survives a reload and one that does not.
   */
  replayOnto: (
    text: string,
    baseText: string | undefined,
  ) => { replayed: string[]; dropped: string[] } | undefined;
  enqueue: (work: () => Promise<void>) => Promise<void>;
  clearDivergence: () => void;
  refresh: () => Promise<void>;
  /** Whether the branch reached the remote. Ignored here — see `replay`. */
  sendUnpushed: () => Promise<boolean>;
}

/**
 * What taking theirs left behind.
 *
 * `kept` names the branch that holds the commit only this browser had, and is
 * absent when the remote already held every local commit, so nothing needed
 * keeping. The branch is local until somebody pushes it (A67).
 */
export interface TakenTheirs {
  kept: string | undefined;
}

export interface ReplayedOntoTheirs extends TakenTheirs {
  replayed: string[];
  dropped: string[];
}

export interface ConflictAnswers {
  takeTheirs: () => Promise<TakenTheirs | undefined>;
  keepMine: () => Promise<string | undefined>;
  replayOntoTheirs: () => Promise<ReplayedOntoTheirs | undefined>;
}

export const conflictAnswers = (context: ConflictContext): ConflictAnswers => {
  const {
    workspaceId,
    repositoryId,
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
  } = context;

  /**
   * Put the commit only this browser has on a branch of its own, before a
   * reset drops it.
   *
   * Named `<branch>-mine-<sha>`, so the name says which commit it holds and a
   * second reset over the same commit finds the branch already there. Nothing
   * to keep when the remote holds HEAD: the reset then drops no commit.
   */
  const keepMineAside = async (): Promise<string | undefined> => {
    const mine = await head(workspaceId, repositoryId);
    if (mine === undefined) return undefined;
    if ((await remoteHeldOids(workspaceId, repositoryId)).has(mine)) return undefined;

    const name = `${branch()}-mine-${mine.slice(0, 7)}`;
    await keepBranchAt(workspaceId, repositoryId, name, mine);
    return name;
  };

  return {
    async takeTheirs() {
      const taken = diverged();
      if (!hasRemote || taken === undefined) return undefined;
      // The one thing it would destroy. Refused rather than confirmed — see
      // the module note.
      if (isDirty()) return undefined;

      const held: { kept: string | undefined } = { kept: undefined };
      await enqueue(async () => {
        held.kept = await keepMineAside();
        await resetToRemoteBranch(workspaceId, repositoryId, branch());
        clearDivergence();
        await refresh();
      });

      // The board follows the file, or the canvas would still be showing the
      // version that was just replaced.
      await reloadFromDisk();

      return { kept: held.kept };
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
      // local-only branch survives in one browser. Phase 39
      // `sendUnpushed` refreshes, and a refresh now reads the remote's branch
      // list off the refs — so publishing the branch and noticing it is on the
      // remote are one act rather than two that have to be ordered.
      await sendUnpushed();

      return name;
    },

    async replayOntoTheirs() {
      const taken = diverged();
      if (taken === undefined || isDirty()) return undefined;

      // Theirs FIRST, at the git level, so the tracking base moves and the
      // commit below builds on the remote's line rather than the old one.
      const held: { kept: string | undefined } = { kept: undefined };
      await enqueue(async () => {
        held.kept = await keepMineAside();
        await resetToRemoteBranch(workspaceId, repositoryId, branch());
      });

      const outcome = replayOnto(taken.text, taken.base?.text);
      if (!outcome) {
        // Theirs is on disk already and the commit is on its backup, so the
        // state is take-theirs. Say so, rather than leave the dialog over a
        // tree it no longer describes.
        await enqueue(async () => {
          clearDivergence();
          await refresh();
        });
        await reloadFromDisk();
        return undefined;
      }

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

      return { replayed: outcome.replayed, dropped: outcome.dropped, kept: held.kept };
    },
  };
};
