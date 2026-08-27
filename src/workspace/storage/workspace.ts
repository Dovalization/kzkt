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
 * Take a repository out of this browser.
 *
 * **The only way anything leaves a workspace**, and a workspace with no such
 * door accumulates whatever is ever put in it — which is how a directory named
 * after an absent value ended up sitting in one with no way to remove it.
 *
 * **It says nothing about what is lost, because it cannot.** A repository with
 * a remote is a copy of something that still exists; one without is the only
 * copy there is. The surface that offers this is what has to know the
 * difference, and `workspace-list.tsx` is where that judgement lives.
 *
 * Depth-first, because `rmdir` removes an empty directory and nothing else.
 */
/**
 * Take a repository out of this browser, and say whether it went.
 *
 * **It returned `void` and could not fail**, which is a worse contract than it
 * looks: `removeTree` swallows every error on purpose — a partial tree should
 * not stop the rest of it going — so the promise resolved whether or not
 * anything had been deleted, and a caller's `.catch` toast was unreachable
 * code. A removal that silently did nothing looked exactly like one that
 * worked, until the list was reloaded.
 *
 * So the outcome is CHECKED rather than assumed: the root either reads as gone
 * or it does not, and that is the answer regardless of which recursive step
 * failed.
 */
export const forgetRepository = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const path = repositoryRoot(id);
  await removeTree(workspaceId, path);

  return await workspaceFilesystem(workspaceId)
    .promises.readdir(path)
    .then(() => false)
    .catch(() => true);
};

const removeTree = async (workspaceId: string, path: string): Promise<void> => {
  const fs = workspaceFilesystem(workspaceId).promises;
  const names = await fs.readdir(path).catch(() => undefined);

  // Not a directory, so it is a file and `unlink` is the whole of it.
  if (names === undefined) {
    await fs.unlink(path).catch(() => undefined);
    return;
  }

  await names.reduce(async (done, name) => {
    await done;
    return await removeTree(workspaceId, `${path}/${name}`);
  }, Promise.resolve());

  await fs.rmdir(path).catch(() => undefined);
};
