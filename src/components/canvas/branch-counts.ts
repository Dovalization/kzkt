import {
  countCommitsAhead,
  countCommitsBehind,
  readRemoteReachableOids,
  readRemoteTrackingOids,
} from "@/workspace/storage/refs";

import type { RepositoryId } from "@/workspace/repository";

export interface BranchCounts {
  aheadCount: number;
  behindCount: number;
}

const NOTHING_TO_COUNT: BranchCounts = { aheadCount: 0, behindCount: 0 };

/** A history that cannot be read counts as none, and then its last commit is still not on the remote. */
const countAhead = async (
  workspaceId: string,
  repositoryId: RepositoryId,
  branch: string,
  localHead: string,
): Promise<number> => {
  const count = await countCommitsAhead(workspaceId, repositoryId, branch);
  if (count > 0) return count;
  const isSent = (await readRemoteReachableOids(workspaceId, repositoryId)).has(localHead);
  return isSent ? 0 : 1;
};

/**
 * How far a branch and its remote are apart. A count walks both histories, and the binding asks after
 * each edit. A commit names its whole history, so a count stands until one of the commits that it
 * started from is another one, whoever moved it.
 */
export const createBranchCounter = (workspaceId: string, repositoryId: RepositoryId) => {
  const last = { key: "", counts: NOTHING_TO_COUNT, clearCount: 0 };

  /**
   * For after a fetch, also one that failed. A fetch moves a branch of the remote before its commits
   * are on disk, and a count in that moment is wrong under a key that stays right.
   */
  const clear = (): void => {
    last.key = "";
    last.clearCount += 1;
  };

  const count = async (
    branch: string,
    localHead: string | undefined,
    remoteTrackingOid: string | undefined,
  ): Promise<BranchCounts> => {
    if (localHead === remoteTrackingOid) return NOTHING_TO_COUNT;

    // Every branch of the remote, because a commit that any of them has is not ahead.
    const held = await readRemoteTrackingOids(workspaceId, repositoryId);
    const key = JSON.stringify([branch, localHead, remoteTrackingOid, held]);
    if (key === last.key) return last.counts;

    const { clearCount } = last;
    const counts = {
      aheadCount:
        localHead === undefined
          ? 0
          : await countAhead(workspaceId, repositoryId, branch, localHead),
      behindCount: await countCommitsBehind(workspaceId, repositoryId, branch),
    };
    // A count that began during a fetch ends after it, and is still a wrong one.
    if (clearCount === last.clearCount) Object.assign(last, { key, counts });
    return counts;
  };

  return { count, clear };
};
