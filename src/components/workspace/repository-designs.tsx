"use client";

import { useEffect, useState } from "react";

import { isDesignPath } from "kzkt/design/format/discover";
import { RefreshCw } from "lucide-react";

import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { Button } from "@/components/ui/button";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { scanDesigns } from "@/git-provider/design-scan";
import { readFile, workingPaths } from "@/workspace/storage/working-tree";
import { openWorkingCopy, updateFromRemote } from "@/workspace/storage/workspace";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";
import type { RepositoryOrigin } from "@/workspace/repository";
import type { RemoteUpdate } from "@/workspace/storage/workspace";

/**
 * The designs in a repository, listed out of a clone.
 *
 * **Browsing clones, which was decided before it was built and measured before
 * it was decided.** A clone of the reference repository is 853 ms and 36 KB at
 * depth 1 and 750 ms and 64 KB in full — the shallow one SLOWER, because at this
 * size round trips dominate bytes. So the full history comes down, and the
 * question of what to do when somebody needs a commit the shallow clone cut off
 * never arises. Phase 39.5
 *
 * **What it costs is somebody who bounces off three repositories without
 * opening anything**: three clones, about 108 KB, and two and a half seconds of
 * work nobody used. Accepted, because browsing then opening is the common path
 * and cloning here makes the open cost zero requests instead of two.
 *
 * The alternative rejected outright was listing from a cache when one exists and
 * from the provider otherwise. It is the fastest and it makes the answer depend
 * on whether you happened to open a design earlier, which is the
 * state-dependent behaviour this codebase keeps deleting.
 */

interface RepositoryDesignsProps {
  workspaceId: string;
  repositoryId: string;
  origin: RepositoryOrigin;
  defaultBranch: string;
  /** For the links out, which are addresses rather than local ids. */
  repository: Repository;
}

type Listing =
  { kind: "reading" } | { kind: "listed"; scan: RepositoryScan } | { kind: "unreachable" };

/** What a fetch did, in the words the git button uses for the same outcomes. */
const FETCH_SAID: Record<RemoteUpdate, Parameters<typeof toast.add>[0]> = {
  updated: { title: "Took the repository's newer version" },
  current: { title: "Already up to date" },
  kept: {
    title: "Kept this copy's own work",
    description: "The branch has work of its own. Open a design to choose a version.",
  },
};

export function RepositoryDesigns({
  workspaceId,
  repositoryId,
  origin,
  defaultBranch,
  repository,
}: RepositoryDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });
  const [isFetching, setIsFetching] = useState(false);
  // Bumped after a fetch, so the listing effect reads the tree again.
  const [fetchedAt, setFetchedAt] = useState(0);

  /*
   * The one control a clone needs that a design does not: a design fetches
   * when it opens, and a list nobody opens a design from lists what the clone
   * held the day it was made (A39).
   */
  const onFetch = () => {
    setIsFetching(true);
    void updateFromRemote(workspaceId, repositoryId)
      .then((outcome) => {
        toast.add(FETCH_SAID[outcome]);
        setFetchedAt(Date.now());
      })
      .catch(() => {
        toast.add({ title: "Could not reach the repository", type: "error" });
      })
      .finally(() => {
        setIsFetching(false);
      });
  };

  useEffect(() => {
    const mounted = { isCurrent: true };

    const list = async (): Promise<void> => {
      await openWorkingCopy(workspaceId, repositoryId, origin, defaultBranch);

      const paths = (await workingPaths(workspaceId, repositoryId)).filter(isDesignPath);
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
  }, [workspaceId, repositoryId, origin, defaultBranch, fetchedAt]);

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
        <Button
          variant="outline"
          size="sm"
          onClick={onFetch}
          isPending={isFetching}
          pendingLabel="Fetching…"
          title="Fetch the repository, and take its newer version when this copy has no work of its own."
        >
          <RefreshCw aria-hidden data-icon="inline-start" />
          Fetch
        </Button>
      </div>
      <DesignsInRepository scan={listing.scan} repository={repository} />
    </div>
  );
}
