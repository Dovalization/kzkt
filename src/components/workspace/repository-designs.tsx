"use client";

import { useEffect, useState } from "react";

import { RefreshCw } from "lucide-react";

import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";
import { Button } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { FailureAction } from "@/components/workspace/failure-action";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { scanDesigns } from "@/git-provider/design-scan";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { readListedDesigns } from "@/workspace/storage/listed-designs";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import { fetchRemote } from "@/workspace/storage/remote";
import { ensureClone, findCloneId } from "@/workspace/storage/workspace";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository as GitProviderRepository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";
import type { Repository, RepositoryId } from "@/workspace/repository";
import type { DesignStanding } from "@/workspace/storage/listed-designs";

interface RepositoryDesignsProps {
  workspaceId: string;
  origin: Repository;
  defaultBranch: string;
  /** For the links out, which are addresses rather than local ids. */
  repository: GitProviderRepository;
}

type Listing =
  | { kind: "reading" }
  | { kind: "listed"; scan: RepositoryScan; standings: ReadonlyMap<string, DesignStanding> }
  | { kind: "failed"; error: AppError };

export function RepositoryDesigns({
  workspaceId,
  origin,
  defaultBranch,
  repository,
}: RepositoryDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });
  const [isChecking, setIsChecking] = useState(false);
  /** Why the provider did not say what it has now. The list is then the one of the last time. */
  const [failure, setFailure] = useState<AppError>();
  const [askedAt, setAskedAt] = useState(0);

  const onCheck = () => {
    setAskedAt(Date.now());
  };

  useEffect(() => {
    const mounted = { isCurrent: true };
    const isAsked = askedAt > 0;

    const show = async (repositoryId: RepositoryId): Promise<void> => {
      const designs = await readListedDesigns(workspaceId, repositoryId, defaultBranch);
      if (!mounted.isCurrent) return;
      const standings = new Map(designs.map((design) => [design.path, design]));
      setListing({ kind: "listed", scan: scanDesigns(designs), standings });
    };

    const fetchList = async (repositoryId: RepositoryId): Promise<void> => {
      const readTheirs = () => readRemoteTrackingOid(workspaceId, repositoryId, defaultBranch);
      const before = await readTheirs();
      await fetchRemote(workspaceId, repositoryId);
      if (!mounted.isCurrent) return;
      setFailure(undefined);
      await show(repositoryId);
      const isSame = (await readTheirs()) === before;
      if (isAsked && isSame) toast.add({ title: "Already up to date", type: "success" });
    };

    const list = async (): Promise<void> => {
      const repositoryId = await findCloneId(workspaceId, origin);
      const { isCloned } = await ensureClone(workspaceId, repositoryId, origin, defaultBranch);
      // The last list at once, and what the provider has now in its place.
      await show(repositoryId);
      if (isCloned || !mounted.isCurrent) return;

      setIsChecking(true);
      await fetchList(repositoryId)
        .catch((error: unknown) => {
          const gitProviderName = GIT_PROVIDER_NAME[repository.gitProvider];
          if (mounted.isCurrent) setFailure(readCaughtError(error, { gitProviderName }));
        })
        .finally(() => {
          if (mounted.isCurrent) setIsChecking(false);
        });
    };

    void list().catch((error: unknown) => {
      if (!mounted.isCurrent) return;
      const gitProviderName = GIT_PROVIDER_NAME[repository.gitProvider];
      setListing({ kind: "failed", error: readCaughtError(error, { gitProviderName }) });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, origin, defaultBranch, repository.gitProvider, askedAt]);

  if (listing.kind === "reading") return <DesignListSkeleton label={origin.projectPath} />;

  if (listing.kind === "failed") {
    const handleRetry = () => {
      setListing({ kind: "reading" });
      onCheck();
    };
    const tryAgain = (
      <Button variant="outline" size="sm" onClick={handleRetry}>
        Try again
      </Button>
    );
    const action = (
      <FailureAction
        error={listing.error}
        repository={repository}
        isOnRepositoryPage
        controls={{ retry: tryAgain }}
      />
    );
    return (
      <FailureMessage title="Could not list the designs" error={listing.error} action={action} />
    );
  }

  const tryAgain = (
    <Button variant="outline" size="sm" onClick={onCheck} isPending={isChecking}>
      Try again
    </Button>
  );

  return (
    <div className="flex flex-col gap-3">
      {failure === undefined ? (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={onCheck}
            isPending={isChecking}
            pendingLabel="Checking…"
          >
            <RefreshCw aria-hidden data-icon="inline-start" />
            Check for changes
          </Button>
        </div>
      ) : (
        <div role="status" className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{failure.reason} This list can be old.</p>
          <FailureAction
            error={failure}
            repository={repository}
            isOnRepositoryPage
            controls={{ retry: tryAgain }}
          />
        </div>
      )}
      <DesignsInRepository
        scan={listing.scan}
        standings={listing.standings}
        repository={repository}
      />
    </div>
  );
}
