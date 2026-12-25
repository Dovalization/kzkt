"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { isDesignPath } from "kzkt/design/format/discover";
import { FileCode, Package } from "lucide-react";

import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import { showFailure } from "@/components/workspace/show-failure";
import { writeErrorWords } from "@/shared/errors/catalogue";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { buildBundle } from "@/workspace/storage/bundle";
import { countCommitsAhead, readCurrentBranch } from "@/workspace/storage/refs";
import { listWorkingPaths, readChanges, readFile } from "@/workspace/storage/working-tree";
import { findCloneId } from "@/workspace/storage/workspace";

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
  /** The designs to take out: the one of the address, or each that a backup does not have as it is. */
  designPaths: readonly string[];
}

const toFileName = (path: string): string => path.split("/").at(-1) ?? path;

const readWorkHere = async (
  { workspaceId, origin, designPath }: UnpushedCommitsProps,
  addressedBranch: string | null,
): Promise<WorkHere | undefined> => {
  const repositoryId = await findCloneId(workspaceId, origin);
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
    .map(({ path }) => path)
    .filter((path) => designPath === undefined || path === designPath);
  if (commitCount === 0 && uncommitted.length === 0) return undefined;

  const ownPaths = designPath !== undefined && paths.includes(designPath) ? [designPath] : [];
  return {
    repositoryId,
    branch,
    commitCount,
    uncommittedOn: uncommitted.length > 0 ? current : undefined,
    designPaths: designPath === undefined ? uncommitted : ownPaths,
  };
};

/**
 * The work that this browser holds and the repository does not, for a page that cannot open it, with
 * the way to take it out. It says nothing where there is none.
 */
export function UnpushedCommits({ workspaceId, origin, designPath }: UnpushedCommitsProps) {
  const [work, setWork] = useState<WorkHere>();
  const addressedBranch = useSearchParams().get("branch");

  useEffect(() => {
    const mounted = { isCurrent: true };

    // Most people who open a shared link have no copy of the repository, and that is not a failure.
    void readWorkHere({ workspaceId, origin, designPath }, addressedBranch)
      .catch(() => undefined)
      .then((found) => {
        if (mounted.isCurrent) setWork(found);
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, origin, designPath, addressedBranch]);

  if (work === undefined) return null;

  const { repositoryId, branch, commitCount, uncommittedOn, designPaths } = work;
  const commits = commitCount === 1 ? "1 commit" : `${commitCount.toString()} commits`;
  const sentences = [
    commitCount > 0 ? `${commits} not pushed yet.` : undefined,
    uncommittedOn && writeErrorWords("uncommitted-changes", { branch: uncommittedOn }).reason,
  ].filter(Boolean);
  // A design has a file of its own to take, unless it is not among the files that are here now.
  const isFileOffered = designPath !== undefined && designPaths.length > 0;
  const isBackupUseful = commitCount > 0 && !isFileOffered;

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
      label: designPath === undefined ? `Export ${fileName}` : "Export design file",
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
