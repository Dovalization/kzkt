import { pushCommits } from "@/app/designs/repository-actions";
import { describeCommitFailure } from "@/git-provider/port";
import { readUnpushed } from "@/workspace/storage/push";
import { markCommitPushed, markPushed } from "@/workspace/storage/working-copy";

import type { PushTarget } from "@/app/designs/repository-actions";
import type { PushResult } from "@/git-provider/push";
import type { PushStatus } from "@/workspace/local-repository-state";
import type { RepositoryId } from "@/workspace/repository";

/**
 * Sending this copy's commits to the remote.
 *
 * **Lifted out of `repository-binding.ts` when that file hit its budget**, and
 * it is a subject rather than a slice: everything left there maintains a
 * relationship that holds continuously, and this is one errand with a
 * beginning and an end. It is also the only part of the binding that talks to
 * a Server Action in a loop, which is what makes its failure modes its own.
 *
 * The context is verbs and readers rather than the binding's mutable state,
 * for the reason `conflict-resolution.ts` gives: the reads are LIVE, so a
 * value captured when this factory ran would be stale by the time somebody
 * presses push.
 */

/** The snapshot fields a push writes. Narrower than the binding's whole state. */
export interface PushReport {
  isPushing?: boolean;
  lastPush?: PushStatus | undefined;
  failure?: string | undefined;
  basedOn?: string;
}

export interface PushContext {
  workspaceId: string;
  repositoryId: RepositoryId;
  /** Where it goes. `undefined` is a repository with nowhere to push. */
  remote: { gitProvider: string; host: string; projectPath: string } | undefined;
  branch: () => string;
  /**
   * The branch the design was OPENED at, which is not always the one HEAD is
   * on — and only that one answers the question `basedOn` is asked. A push to
   * a side branch says nothing about whether the head a refresh brought is
   * newer than what this client has.
   */
  openedAt: string;
  /** `PushResult` → the status the bar shows. Owned by the binding's vocabulary. */
  toPushStatus: (result: PushResult) => PushStatus;
  publish: (over: PushReport) => void;
  refresh: () => Promise<void>;
  /** A push is how a local branch stops being local, so the list is re-read. */
  refreshRemoteBranches: () => void;
}

export const pushUnpushed = (context: PushContext) => {
  const {
    workspaceId,
    repositoryId,
    remote,
    branch,
    openedAt,
    toPushStatus,
    publish,
    refresh,
    refreshRemoteBranches,
  } = context;

  /**
   * Replay every commit the remote has not seen, onto the commit it is at.
   *
   * **The whole list, not the tip.** Sending the current document as one commit
   * was indistinguishable from replay only while every push succeeded: the
   * moment one failed, two local commits shared one push and the first one's
   * message was gone. `docs/MILESTONE-33.md`
   *
   * The branch is `at.branch` — where HEAD is — rather than the one the design
   * was opened at, which is the defect this phase exists to fix.
   *
   * **The last commit that LANDED is what gets marked**, not the last one sent.
   * A partial push is a real state here: replay stops at the first refusal and
   * the remote keeps the prefix, so the next attempt resumes from what arrived
   * rather than sending it all again.
   */
  return async () => {
    /*
     * Nothing to do, and nothing to report. A repository with no remote has no
     * push that failed — it has nowhere to push, which the bar says in its own
     * item rather than as a failed operation.
     */
    if (remote === undefined) return;

    const target = branch();
    const work = await readUnpushed(workspaceId, repositoryId, target);

    if (work.kind === "none") {
      await refresh();
      return;
    }

    if (work.kind === "no-base") {
      /*
       * Not `unreachable`. The provider was never asked — there is no commit to
       * build on, so there is nothing to send — and a header reading "cannot
       * reach the repository" would be a claim about the network that nobody
       * checked. The work IS committed and here alone, which `unpushed` says
       * exactly; the reason it cannot travel goes in the panel beside it.
       *
       * Reachable in practice for a branch made before this app recorded the
       * pair, and for one whose base is no longer in its history. The bundle is
       * the way out either way, which is why it is named.
       */
      publish({
        failure: `This copy has no record of where ${target} begins on the remote, so there is nothing to push onto. Download a bundle to keep this work.`,
      });
      return;
    }

    publish({ isPushing: true });

    // Typed, so a field the action requires and this forgets is a compile
    // error. It was neither, and a push was refused with a message about a
    // field nothing reads.
    const where: PushTarget = {
      gitProvider: remote.gitProvider,
      host: remote.host,
      projectPath: remote.projectPath,
      branch: target,
    };

    const answer = await pushCommits(
      where,
      work.commits.map((each) => ({
        localOid: each.oid,
        message: each.message,
        files: each.files,
        deletions: each.deletions,
      })),
      work.parentSha,
    );

    if (!answer.success) {
      publish({ isPushing: false, lastPush: "unreachable", failure: answer.message });
      return;
    }

    const result = answer.data;

    /*
     * Every pair, not just the last, and the difference is what the Commits
     * tab shows.
     *
     * `landed` is one `{ localOid, sha }` per commit the remote accepted. The
     * last one is the branch's new tracking pair; ALL of them are the only
     * true shas this app can name, because a local oid is not the sha that
     * lands and no reachable API makes them equal. `docs/BROWSER-GIT.md`
     */
    await Promise.all(
      result.landed.map(
        async (each) => await markCommitPushed(workspaceId, repositoryId, each.localOid, each.sha),
      ),
    );

    const arrived = result.landed.at(-1);
    if (arrived) {
      await markPushed(workspaceId, repositoryId, target, arrived.localOid, arrived.sha);
    }

    publish({
      isPushing: false,
      lastPush: toPushStatus(result),
      failure: result.kind === "pushed" ? undefined : describeCommitFailure(result.reason),
      // Only the branch the design was opened at answers the question
      // `basedOn` is asked: whether the head a refresh brought is newer than
      // what this client has. A push to a side branch says nothing about it.
      ...(arrived && target === openedAt ? { basedOn: arrived.sha } : {}),
    });
    await refresh();

    // A push is how a local branch stops being local, so the list the panel
    // marks from has to be re-read here as well as after a delete.
    if (result.kind === "pushed") void refreshRemoteBranches();
  };
};
