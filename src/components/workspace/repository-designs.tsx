"use client";

import { useEffect, useState } from "react";

import { isDesignPath } from "kzkt/design/format/discover";
import { RefreshCw } from "lucide-react";

import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { Button } from "@/components/ui/button";
import { Noted } from "@/components/ui/noted";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { scanDesigns } from "@/git-provider/design-scan";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { listWorkingPaths, readFile } from "@/workspace/storage/working-tree";
import { ensureClone, findCloneId, pullBranch } from "@/workspace/storage/workspace";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository as GitProviderRepository } from "@/git-provider/repository";
import type { Repository } from "@/workspace/repository";
import type { PullResult } from "@/workspace/storage/workspace";

interface RepositoryDesignsProps {
  workspaceId: string;
  origin: Repository;
  defaultBranch: string;
  /** For the links out, which are addresses rather than local ids. */
  repository: GitProviderRepository;
}

type Listing =
  { kind: "reading" } | { kind: "listed"; scan: RepositoryScan } | { kind: "unreachable" };

/** What a fetch did, in the words the git button uses for the same outcomes. */
const PULL_SAID: Record<PullResult, Parameters<typeof toast.add>[0]> = {
  updated: { title: "Took the repository's newer version", type: "success" },
  current: { title: "Already up to date", type: "success" },
  kept: {
    title: "Kept this clone's own work",
    description: "Open a design to choose a version.",
    type: "warning",
  },
};

export function RepositoryDesigns({
  workspaceId,
  origin,
  defaultBranch,
  repository,
}: RepositoryDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });
  const [isPulling, setIsPulling] = useState(false);
  // Bumped after a fetch, so the listing effect reads the tree again.
  const [fetchedAt, setFetchedAt] = useState(0);

  /*
   * The one control a clone needs that a design does not: a design fetches
   * when it opens, and a list nobody opens a design from lists what the clone
   * held the day it was made (A39).
   */
  const onPull = () => {
    setIsPulling(true);
    void findCloneId(workspaceId, origin)
      .then((repositoryId) => pullBranch(workspaceId, repositoryId))
      .then((outcome) => {
        toast.add(PULL_SAID[outcome]);
        setFetchedAt(Date.now());
      })
      .catch((error: unknown) => {
        showFailure({
          title: "Could not pull the repository",
          error: readCaughtError(error, {
            gitProviderName: GIT_PROVIDER_NAME[repository.gitProvider],
          }),
          repository,
          isOnRepositoryPage: true,
          steps: { retry: { children: "Try again", onClick: onPull } },
        });
      })
      .finally(() => {
        setIsPulling(false);
      });
  };

  useEffect(() => {
    const mounted = { isCurrent: true };

    const list = async (): Promise<void> => {
      const repositoryId = await findCloneId(workspaceId, origin);
      await ensureClone(workspaceId, repositoryId, origin, defaultBranch);

      const paths = (await listWorkingPaths(workspaceId, repositoryId)).filter(isDesignPath);
      const files = await Promise.all(
        paths.map(async (path) => ({
          path,
          text: (await readFile(workspaceId, repositoryId, path)) ?? "",
        })),
      );
      if (!mounted.isCurrent) return;

      // Complete, always: a clone brings the whole tree, so the truncation a
      // provider's listing could report cannot happen here.
      setListing({ kind: "listed", scan: scanDesigns(files) });
    };

    void list().catch(() => {
      if (mounted.isCurrent) setListing({ kind: "unreachable" });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, origin, defaultBranch, fetchedAt]);

  if (listing.kind === "reading") return <DesignListSkeleton label={origin.projectPath} />;

  if (listing.kind === "unreachable") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        {origin.projectPath} could not be fetched. It may be empty, or the connection may no longer
        reach it.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Noted
          note="Pull the repository, and take its newer version when this clone has no work of its own."
          render={
            <Button
              variant="outline"
              size="sm"
              onClick={onPull}
              isPending={isPulling}
              pendingLabel="Pulling…"
            />
          }
        >
          <RefreshCw aria-hidden data-icon="inline-start" />
          Pull
        </Noted>
      </div>
      <DesignsInRepository scan={listing.scan} repository={repository} />
    </div>
  );
}
