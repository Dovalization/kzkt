import {
  countCommitsAhead,
  countCommitsBehind,
  readRemoteTrackingOids,
} from "@/workspace/storage/refs";

import type { RepositoryId } from "@/workspace/repository";

export interface BranchCounts {
  aheadCount: number;
  behindCount: number;
}

const NOTHING_TO_COUNT: BranchCounts = { aheadCount: 0, behindCount: 0 };

/**
 * How far a branch and its remote are apart. A count walks both histories, and the binding asks after
 * each edit. A commit names its whole history, so a count stands until one of the commits that it
 * started from is another one, whoever moved it.
 */
export const createBranchCounter = (workspaceId: string, repositoryId: RepositoryId) => {
  const last: { key: string; counts: BranchCounts } = { key: "", counts: NOTHING_TO_COUNT };

  return async (
    branch: string,
    localHead: string | undefined,
    remoteTrackingOid: string | undefined,
  ): Promise<BranchCounts> => {
    if (localHead === remoteTrackingOid) return NOTHING_TO_COUNT;

    // Every branch of the remote, because a commit that any of them has is not ahead.
    const held = await readRemoteTrackingOids(workspaceId, repositoryId);
    const key = JSON.stringify([branch, localHead, remoteTrackingOid, held]);
    if (key !== last.key) {
      last.counts = {
        aheadCount:
          localHead === undefined ? 0 : await countCommitsAhead(workspaceId, repositoryId, branch),
        behindCount: await countCommitsBehind(workspaceId, repositoryId, branch),
      };
      last.key = key;
    }
    return last.counts;
  };
};
