import { toDesignName } from "kzkt/design/format/discover";

import { assertReadableVersion } from "@/components/canvas/design-file";
import { AppFailure } from "@/shared/errors/app-failure";
import { commitInTurn, mergeBase, readHeadOid } from "@/workspace/storage/history";
import { applyRebase, planRebase, takeRemoteVersion } from "@/workspace/storage/rebase";
import {
  createBranch,
  ensureBranchAt,
  listBranches,
  readCurrentBranch,
  readRemoteReachableOids,
  readRemoteTrackingOid,
} from "@/workspace/storage/refs";
import { readFileAt } from "@/workspace/storage/working-tree";

import type { LocalRepositorySnapshot } from "@/components/canvas/repository-snapshot";
import type { RepositoryId } from "@/workspace/repository";
import type { CommitAuthor } from "@/workspace/storage/history";

/**
 * The three answers to a branch that moved under work that is still here.
 *
 * This is a separate module from the binding because it is the opposite of what the binding does: three
 * things somebody chooses between, once, at a moment when the relationship has broken.
 */

/**
 * The design as it stood at the commit two lines last shared. It is local and costs no request: the
 * fetch that moved the tracking ref brought the objects with it.
 *
 * `undefined` whenever the answer is not exactly one commit holding exactly one readable file. No
 * `Design` crosses this boundary: bytes in, bytes out.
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
  /**
   * Throws over uncommitted work, which is the only thing that taking theirs would destroy. With a
   * path it is the work in that file only, and their text in it is no work: an answer that the disk
   * refused halfway leaves it there.
   */
  assertNothingToLose: (onlyPath?: string, theirText?: string) => Promise<void>;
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
  /** The file is what this answer put there, so the next write does not take it for news. */
  readFileAgain: () => Promise<unknown>;
  /** Puts the edits that are only on the board into the file, in the turn that asks for it. */
  writeUnwritten: () => Promise<void>;
  /** A step of git that writes over the files, and the board that follows it, in one turn. */
  runFileChange: (step: () => Promise<unknown>) => Promise<void>;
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
  /**
   * Work that takes its turn after the writes, and that no other tab does at the same time. It throws
   * what the work threw.
   */
  enqueue: (work: () => Promise<void>) => Promise<void>;
  clearDivergence: () => void;
  refresh: () => Promise<void>;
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
  /** Other designs that both sides changed. Mine are on `kept` too, and theirs is on the board's branch. */
  otherDesigns: readonly string[];
}

export interface ReplayedOntoTheirs extends TakenTheirs {
  replayed: string[];
  dropped: string[];
}

export interface ConflictAnswers {
  takeTheirs: () => Promise<TakenTheirs>;
  keepMine: () => Promise<string>;
  replayOntoTheirs: () => Promise<ReplayedOntoTheirs>;
}

const NO_OTHER_VERSION = "There is no other version to choose from.";

/** For a file that both sides changed, and that no choice about the design on the board settles. */
export const toOtherDesignFailure = ([path = ""]: readonly string[]): AppFailure =>
  new AppFailure("other-design-differs", { designName: toDesignName(path) });

/** For work that a step would write over. This design first, because the person is at it. */
export const toUncommittedFailure = ({
  branch,
  changes,
  otherChanges,
}: Pick<LocalRepositorySnapshot, "branch" | "changes" | "otherChanges">): AppFailure => {
  const [other] = changes.length > 0 ? [] : otherChanges;
  return other === undefined
    ? new AppFailure("uncommitted-changes", { branch })
    : new AppFailure("other-design-uncommitted", { designName: toDesignName(other.path) });
};

interface TheirStep {
  run: () => Promise<unknown>;
  otherDesigns: readonly string[];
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
    assertNothingToLose,
    writeUnwritten,
    reloadFromDisk,
    readFileAgain,
    runFileChange,
    replayOnto,
    enqueue,
    clearDivergence,
    refresh,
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
    const mine = await readHeadOid(workspaceId, repositoryId);
    if (mine === undefined) return undefined;
    if ((await readRemoteReachableOids(workspaceId, repositoryId)).has(mine)) return undefined;

    const name = `${branch()}-mine-${mine.slice(0, 7)}`;
    await ensureBranchAt(workspaceId, repositoryId, name, mine);
    return name;
  };

  /**
   * The version that a reset takes, read before it. The remote can be past the version that the dialog
   * compared, and one that nobody can read must not replace the files.
   */
  const readTheirs = async (): Promise<string | undefined> => {
    const oid = await readRemoteTrackingOid(workspaceId, repositoryId, branch());
    const text =
      oid === undefined ? undefined : await readFileAt(workspaceId, repositoryId, oid, designPath);
    assertReadableVersion(text, branch());
    return text;
  };

  /**
   * The step that takes their version of this design. The commits that only this copy has on other
   * designs come along: they are not what the person was asked about.
   */
  const buildTheirStep = async (): Promise<TheirStep> => {
    // Another tab can have moved the files to another branch since the window opened.
    if ((await readCurrentBranch(workspaceId, repositoryId)) !== branch()) {
      throw new AppFailure("change-in-progress");
    }
    const outlook = await planRebase(workspaceId, repositoryId, branch(), designPath);
    if (outlook.kind === "clean") {
      return { run: () => applyRebase(workspaceId, repositoryId, outlook), otherDesigns: [] };
    }
    // Two histories with nothing in common, or other designs that both sides changed too. Each of
    // those would wait for the other, so the whole of theirs comes, and all of mine is on the backup.
    await assertNothingToLose();
    return {
      run: () => takeRemoteVersion(workspaceId, repositoryId, branch()),
      otherDesigns: outlook.kind === "conflict" ? outlook.paths.map(toDesignName) : [],
    };
  };

  return {
    async takeTheirs() {
      if (!hasRemote || diverged() === undefined) throw new Error(NO_OTHER_VERSION);

      const held: TakenTheirs = { kept: undefined, otherDesigns: [] };
      await enqueue(async () => {
        // The one thing it would destroy. Refused rather than confirmed — see the module note.
        await assertNothingToLose(designPath, await readTheirs());
        const { run, otherDesigns } = await buildTheirStep();
        Object.assign(held, { kept: await keepMineAside(), otherDesigns });
        await runFileChange(run);
        clearDivergence();
        await refresh();
      });

      return held;
    },

    async keepMine() {
      if (!hasRemote) throw new Error(NO_OTHER_VERSION);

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

      return name;
    },

    async replayOntoTheirs() {
      const taken = diverged();
      if (taken === undefined) throw new Error(NO_OTHER_VERSION);

      // Theirs FIRST, at the git level, so the tracking base moves and the
      // commit below builds on the remote's line rather than the old one.
      const held: TakenTheirs & { theirs: string | undefined } = {
        kept: undefined,
        otherDesigns: [],
        theirs: undefined,
      };
      await enqueue(async () => {
        held.theirs = await readTheirs();
        await assertNothingToLose(designPath, held.theirs);
        const { run, otherDesigns } = await buildTheirStep();
        Object.assign(held, { kept: await keepMineAside(), otherDesigns });
        await run();
        await readFileAgain();
      });

      const outcome = replayOnto(held.theirs ?? taken.text, taken.base?.text);
      if (!outcome) {
        // Theirs is on disk already and the commit is on its backup, so the
        // state is take-theirs. Say so, rather than leave the dialog over a
        // tree it no longer describes.
        await enqueue(async () => {
          clearDivergence();
          await refresh();
        });
        await reloadFromDisk();
        throw new Error("The version of the repository could not be read.");
      }

      /*
       * The store's subscription writes the file, and it is enqueued — so this
       * has to queue behind it or the commit finds a tree the replay has not
       * reached yet.
       */
      await enqueue(async () => {
        // By hand, because a page that goes meanwhile does not hear of the replay any more.
        await writeUnwritten();
        const message = replayMessage(outcome.replayed.length);
        await commitInTurn(workspaceId, repositoryId, message, author, designPath);
        clearDivergence();
        await refresh();
      });

      const { replayed, dropped } = outcome;
      return { replayed, dropped, kept: held.kept, otherDesigns: held.otherDesigns };
    },
  };
};
