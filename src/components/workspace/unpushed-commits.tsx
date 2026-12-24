"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { countCommitsAhead, readCurrentBranch } from "@/workspace/storage/refs";
import { findCloneId } from "@/workspace/storage/workspace";

import type { Repository } from "@/workspace/repository";

interface UnpushedCommitsProps {
  workspaceId: string;
  origin: Repository;
}

/**
 * How many commits this browser holds that the repository does not, on the branch of the address.
 * It says that work is safe where the page itself cannot open, and nothing where there is none.
 */
export function UnpushedCommits({ workspaceId, origin }: UnpushedCommitsProps) {
  const [commitCount, setCommitCount] = useState(0);
  const addressedBranch = useSearchParams().get("branch");

  useEffect(() => {
    const mounted = { isCurrent: true };

    const count = async (): Promise<void> => {
      const repositoryId = await findCloneId(workspaceId, origin);
      const branch = addressedBranch ?? (await readCurrentBranch(workspaceId, repositoryId));
      const counted =
        branch === undefined ? 0 : await countCommitsAhead(workspaceId, repositoryId, branch);
      if (mounted.isCurrent) setCommitCount(counted);
    };
    // Most people who open a shared link have no copy of the repository, and that is not a failure.
    void count().catch(() => undefined);

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, origin, addressedBranch]);

  if (commitCount === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {commitCount === 1 ? "1 commit" : `${commitCount} commits`} not pushed yet.
    </p>
  );
}
