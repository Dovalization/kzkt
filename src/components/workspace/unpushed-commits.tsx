"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { isDesignPath } from "kzkt/design/format/discover";
import { FileCode, Package } from "lucide-react";

import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { FailureAction } from "@/components/workspace/failure-action";
import { showFailure } from "@/components/workspace/show-failure";
import { AppFailure } from "@/shared/errors/app-failure";
import { writeErrorWords } from "@/shared/errors/catalogue";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { buildBundle } from "@/workspace/storage/bundle";
import {
  countCommitsAhead,
  readBranchTip,
  readCurrentBranch,
  readRemoteReachableOids,
} from "@/workspace/storage/refs";
import { listWorkingPaths, readChanges, readFile } from "@/workspace/storage/working-tree";
import { findCloneId, isRepository } from "@/workspace/storage/workspace";

import type { AppError } from "@/shared/errors/app-error";
import type { Repository, RepositoryId } from "@/workspace/repository";

interface UnpushedCommitsProps {
  workspaceId: string;
  origin: Repository;
  /** The design that the address names. Without it the page is about the whole repository. */
  designPath?: string | undefined;
}

interface WorkHere {
  repositoryId: RepositoryId;
  branch: string;
  commitCount: number;
  /** The branch of the files on disk, where one of them has changes that are in no commit. */
  uncommittedOn: string | undefined;
  /** The designs to take out: the one of the address, and each that a backup does not have as it is. */
  designPaths: readonly string[];
}

type Reading =
  { kind: "none" } | { kind: "work"; work: WorkHere } | { kind: "failed"; error: AppError };

const toFileName = (path: string): string => path.split("/").at(-1) ?? path;

/** A history that cannot be read counts as none, and then the page would be silent about work. */
const assertCountedAll = async (
  workspaceId: string,
  repositoryId: RepositoryId,
  branch: string,
): Promise<void> => {
  const tip = await readBranchTip(workspaceId, repositoryId, branch);
  const isSent =
    tip === undefined || (await readRemoteReachableOids(workspaceId, repositoryId)).has(tip);
  if (!isSent) throw new AppFailure("storage-failed");
};

const readWorkHere = async (
  { workspaceId, origin, designPath }: UnpushedCommitsProps,
  addressedBranch: string | null,
): Promise<WorkHere | undefined> => {
  const repositoryId = await findCloneId(workspaceId, origin);
  // Most people who open a shared link have no copy of the repository, and that is not a failure.
  if (!(await isRepository(workspaceId, repositoryId))) return undefined;
  const current = await readCurrentBranch(workspaceId, repositoryId);
  const branch = addressedBranch ?? current;
  if (branch === undefined) return undefined;

  const [commitCount, changes, paths] = await Promise.all([
    countCommitsAhead(workspaceId, repositoryId, branch),
    readChanges(workspaceId, repositoryId),
    listWorkingPaths(workspaceId, repositoryId),
  ]);
  const uncommitted = changes
    .filter(({ path, kind }) => isDesignPath(path) && kind !== "deleted")
    .map(({ path }) => path);
  if (commitCount === 0) await assertCountedAll(workspaceId, repositoryId, branch);
  if (commitCount === 0 && uncommitted.length === 0) return undefined;

  const ownPaths = designPath !== undefined && paths.includes(designPath) ? [designPath] : [];
  return {
    repositoryId,
    branch,
    commitCount,
    uncommittedOn: uncommitted.length > 0 ? current : undefined,
    designPaths: [...new Set([...ownPaths, ...uncommitted])],
  };
};

/**
 * The work that this browser holds and the repository does not, for a page that cannot open it, with
 * the way to take it out. It says nothing where there is none.
 */
export function UnpushedCommits({ workspaceId, origin, designPath }: UnpushedCommitsProps) {
  const [reading, setReading] = useState<Reading>({ kind: "none" });
  const addressedBranch = useSearchParams().get("branch");

  useEffect(() => {
    const mounted = { isCurrent: true };

    void readWorkHere({ workspaceId, origin, designPath }, addressedBranch)
      .then((work): Reading => (work === undefined ? { kind: "none" } : { kind: "work", work }))
      .catch((error: unknown): Reading => ({ kind: "failed", error: readCaughtError(error) }))
      .then((next) => {
        if (mounted.isCurrent) setReading(next);
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, origin, designPath, addressedBranch]);

  if (reading.kind === "none") return null;
  if (reading.kind === "failed") {
    const title =
      designPath === undefined ? "Could not list the designs" : "Could not read the design";
    const { error } = reading;
    return <FailureMessage title={title} error={error} action={<FailureAction error={error} />} />;
  }

  const { repositoryId, branch, commitCount, uncommittedOn, designPaths } = reading.work;
  const commits = commitCount === 1 ? "1 commit" : `${commitCount.toString()} commits`;
  const sentences = [
    commitCount > 0 ? `${commits} not pushed yet.` : undefined,
    uncommittedOn && writeErrorWords("uncommitted-changes", { branch: uncommittedOn }).reason,
  ].filter(Boolean);
  // The commits can be about another design, and only the backup has them.
  const isBackupUseful = commitCount > 0;

  const handleBackup = () => {
    void buildBundle(workspaceId, repositoryId)
      .then((bytes) => {
        if (bytes !== undefined) saveAsFile(bytes as BlobPart, `${branch}.bundle`);
      })
      .catch((error: unknown) => {
        showFailure({ title: "Could not make the backup", error: readCaughtError(error) });
      });
  };
  const exports = designPaths.map((path) => {
    const fileName = toFileName(path);
    return {
      path,
      fileName,
      label: path === designPath ? "Export design file" : `Export ${fileName}`,
      readText: () => readFile(workspaceId, repositoryId, path),
    };
  });

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">{sentences.join(" ")}</p>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {isBackupUseful && (
          <Button variant="outline" size="sm" onClick={handleBackup}>
            <Package aria-hidden data-icon="inline-start" />
            Download backup
          </Button>
        )}
        {exports.map(({ path, fileName, label, readText }) => (
          <ExportDesignDialog
            key={path}
            fileName={fileName}
            readText={readText}
            trigger={
              <Button variant="outline" size="sm">
                <FileCode aria-hidden data-icon="inline-start" />
                {label}
              </Button>
            }
          />
        ))}
      </div>
    </div>
  );
}
