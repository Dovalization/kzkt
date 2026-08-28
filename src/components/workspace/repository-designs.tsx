"use client";

import { useEffect, useState } from "react";

import { isDesignPath } from "kzkt/design/format/discover";

import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { Spinner } from "@/components/ui/spinner";
import { scanDesigns } from "@/git-provider/design-scan";
import { readFile, workingPaths } from "@/workspace/storage/working-tree";
import { openWorkingCopy } from "@/workspace/storage/workspace";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";
import type { RepositoryOrigin } from "@/workspace/repository";

/**
 * The designs in a repository, listed out of a clone.
 *
 * **Browsing clones, which was decided before it was built and measured before
 * it was decided.** A clone of the reference repository is 853 ms and 36 KB at
 * depth 1 and 750 ms and 64 KB in full — the shallow one SLOWER, because at this
 * size round trips dominate bytes. So the full history comes down, and the
 * question of what to do when somebody needs a commit the shallow clone cut off
 * never arises. `docs/MILESTONE-39.5.md`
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

export function RepositoryDesigns({
  workspaceId,
  repositoryId,
  origin,
  defaultBranch,
  repository,
}: RepositoryDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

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
  }, [workspaceId, repositoryId, origin, defaultBranch]);

  if (listing.kind === "reading") {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        Reading {origin.projectPath}…
      </p>
    );
  }

  if (listing.kind === "unreachable") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        {origin.projectPath} could not be fetched. It may be empty, or the connection may no longer
        reach it.
      </p>
    );
  }

  return <DesignsInRepository scan={listing.scan} repository={repository} />;
}
