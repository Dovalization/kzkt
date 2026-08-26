import { isDesignPath, toDesignName } from "kzkt/design/format/discover";

import {
  originUrl,
  type Repository,
  type RepositoryId,
  repositoryRoot,
} from "@/workspace/repository";
import { readCurrentBranch } from "@/workspace/storage/branches";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { countUnpushed } from "@/workspace/storage/push";
import { readOrigin } from "@/workspace/storage/working-copy";
import { changes, workingPaths } from "@/workspace/storage/working-tree";
import {
  EMPTY_WORKSPACE,
  repositoriesIn,
  withRepository,
  type Workspace,
  type WorkspaceRepository,
} from "@/workspace/workspace";

/**
 * What this browser is holding, read off the disk.
 *
 * **There is no manifest, and that is the decision rather than an omission.**
 * Every field a workspace row needs is already somewhere git keeps it — the
 * repositories are directories, the remote is `remote.origin.url`, the designs
 * are the files, and what is uncommitted or unpushed is what `changes` and
 * `countUnpushed` already answer. A file listing all of that would be a second
 * copy of each, and a second copy is a thing that drifts. `docs/MILESTONE-33.md`
 *
 * The cost, accepted: listing costs a handful of reads per repository rather
 * than one read in total. At the number of repositories a person has open that
 * is not worth optimising, and the version worth optimising is the one with a
 * cache and an invalidation rule.
 */

/** A directory is a repository when it has a `.git` in it, and not before. */
const isRepository = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const fs = workspaceFilesystem(workspaceId).promises;
  return await fs
    .stat(`${repositoryRoot(id)}/.git`)
    .then((stats) => stats.isDirectory())
    .catch(() => false);
};

/**
 * The set of repositories this browser holds, keyed.
 *
 * `workspace.ts`'s `Map` has been there since Phase 32 with nothing building
 * one; this is what it was for. Keyed rather than a list because the question a
 * caller has is "do I have this one", and the ordering the surface wants is a
 * property of the surface.
 */
export const readWorkspace = async (workspaceId: string): Promise<Workspace> => {
  const fs = workspaceFilesystem(workspaceId).promises;
  const names = await fs.readdir("/").catch(() => []);

  const found = await Promise.all(
    names.map(async (id): Promise<Repository | undefined> => {
      if (!(await isRepository(workspaceId, id))) return undefined;

      const origin = await readOrigin(workspaceId, id);
      return {
        id,
        name: origin === undefined ? id : origin.projectPath,
        ...(origin === undefined ? {} : { remote: originUrl(origin) }),
      };
    }),
  );

  return found
    .filter((repository) => repository !== undefined)
    .reduce(withRepository, EMPTY_WORKSPACE);
};

/**
 * Every repository, with what is in it and how it stands.
 *
 * In insertion order, which is `readdir`'s and so stable between two reads of
 * an unchanged workspace — the same property `toChanges` sorts for.
 */
export const readRepositories = async (workspaceId: string): Promise<WorkspaceRepository[]> => {
  const repositories = repositoriesIn(await readWorkspace(workspaceId));

  return await Promise.all(
    repositories.map(async (repository): Promise<WorkspaceRepository> => {
      const branch = await readCurrentBranch(workspaceId, repository.id);
      const [paths, pending, unpushed, origin] = await Promise.all([
        workingPaths(workspaceId, repository.id),
        changes(workspaceId, repository.id),
        branch === undefined
          ? Promise.resolve(0)
          : countUnpushed(workspaceId, repository.id, branch),
        readOrigin(workspaceId, repository.id),
      ]);

      return {
        repository,
        origin,
        // The project path names a repository the way somebody would say it out
        // loud; the directory id is what is left for one with no remote.
        designs: paths.filter(isDesignPath).map(toDesignName).sort(),
        branch,
        uncommitted: pending.length,
        unpushed,
      };
    }),
  );
};

/**
 * Move a repository to the directory its address maps to.
 *
 * **What publishing does last.** A repository created here has an id nobody
 * chose — it had no address to derive one from — and the moment it gets one,
 * the design route will look for its working copy under `toRepositoryId` of
 * that address. Renaming the directory is what makes the copy findable there,
 * with its history, rather than leaving it orphaned beside a fresh clone.
 *
 * **It refuses rather than merging**, and that is the conservative end: a
 * directory already at the destination is a working copy of that repository
 * with its own commits, and moving another one on top of it would either lose
 * one history or interleave two. Somebody with both wants to be told.
 */
export type RenameResult = "renamed" | "already-there" | "occupied";

export const renameRepository = async (
  workspaceId: string,
  from: RepositoryId,
  to: RepositoryId,
): Promise<RenameResult> => {
  if (from === to) return "already-there";

  const fs = workspaceFilesystem(workspaceId).promises;
  if (await isRepository(workspaceId, to)) return "occupied";

  await fs.rename(repositoryRoot(from), repositoryRoot(to));
  return "renamed";
};
