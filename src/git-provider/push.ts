import type { CommitFile, CommitResult, GitProviderPort } from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";

/**
 * Replaying local commits onto a remote branch, one at a time.
 *
 * **Not a port member, deliberately.** The port is the intersection —
 * `docs/GIT-NATIVE.md` — and this is a loop over `writeCommit` that every
 * adapter satisfies for free. Declaring it would make each new provider
 * implement a policy rather than a capability, and the policy is the same
 * whoever is on the other end.
 *
 * **Push is replay because the wire protocol is not available.** GitHub sends
 * no CORS headers on its git endpoints, so a browser push would need a proxy
 * that sees every design; the provider's API can already write commits without
 * one. `docs/MILESTONE-32.md`. The cost, accepted there and paid here: the
 * remote's shas are its own, and the two names for one commit are kept in the
 * two places each belongs.
 */

/** One local commit, ready to be told to a provider. */
export interface ReplayCommit {
  /** The pushing repository's name for it, echoed back so it can be marked. */
  localOid: string;
  message: string;
  files: CommitFile[];
  /** Paths it removed. A commit with any refuses — see `PushResult`. */
  deletions: string[];
}

/** A commit that arrived, under both names. */
export interface LandedCommit {
  localOid: string;
  sha: string;
}

/**
 * What a push did.
 *
 * **`refused` carries what landed, because a partial push is a real state.**
 * Git moves a ref once and this cannot: replay is N commits through an API that
 * moves the ref each time, so a failure part-way leaves the remote holding a
 * prefix. Reporting that as a plain failure would tell somebody nothing
 * arrived when some of it did, and the next push would then try to send it
 * again. `docs/MILESTONE-33.md` records why the alternatives are worse —
 * squashing loses the messages replay exists to preserve, and buffering until
 * everything lands throws away work a rate limit had already accepted.
 */
export type PushResult =
  | { kind: "pushed"; landed: LandedCommit[] }
  | { kind: "refused"; landed: LandedCommit[]; reason: CommitResult };

/**
 * Send each commit in turn, and stop at the first one that does not land.
 *
 * **Stops rather than presses on**, because every commit after a refusal has
 * the refused one as its parent — continuing would either fail identically N
 * more times or, worse, succeed against a parent that is not the one the
 * author built on. A retry resumes from what landed.
 *
 * The branch is created on the remote when it is not there, at the commit the
 * caller says this line begins from. That is the case a local branch always
 * produces: branching is free here and invisible to the provider until now.
 */
export const replayCommits = async (
  port: GitProviderPort,
  repository: Repository,
  branch: string,
  commits: readonly ReplayCommit[],
  parentSha: string | undefined,
): Promise<PushResult> => {
  const landed: LandedCommit[] = [];

  const removing = commits.find((each) => each.deletions.length > 0);
  if (removing) {
    return {
      kind: "refused",
      landed,
      reason: {
        kind: "failed",
        reason: `A commit removes ${removing.deletions.join(", ")}, which cannot be pushed yet.`,
      },
    };
  }

  /*
   * A branch the remote does not have is created at the commit this line forks
   * from — unless there is no such commit, which is a repository being
   * published for the first time. Then the first `writeCommit` is git's own
   * initial commit, parentless, and it creates the ref as it lands.
   */
  if (parentSha !== undefined && (await port.readHead(repository, branch)) === undefined) {
    const started = await port.createBranch(repository, parentSha, branch);
    if (started.kind === "failed") {
      return { kind: "refused", landed, reason: { kind: "failed", reason: started.reason } };
    }
  }

  /*
   * The parent moves with every commit, which is what makes this a replay
   * rather than N writes of the same thing. A const-owned object rather than a
   * rebind, and sequential rather than concurrent for the same reason: each
   * commit's parent is the answer to the one before it.
   */
  const at = { parent: parentSha };

  for (const each of commits) {
    const written = await port.writeCommit(repository, branch, {
      parentSha: at.parent,
      files: each.files,
      message: each.message,
    });
    if (written.kind !== "committed") return { kind: "refused", landed, reason: written };

    landed.push({ localOid: each.localOid, sha: written.sha });
    at.parent = written.sha;
  }

  return { kind: "pushed", landed };
};
