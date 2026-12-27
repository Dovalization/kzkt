import { isDesignPath, toDesignName, toDesignPath } from "kzkt/design/format/discover";

import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";
import { waitForPendingWrites } from "@/shared/infra/unload-warning";
import { WrongKeyError } from "@/workspace/encrypted-file";
import {
  isLocalRepositoryId,
  type LocalRepository,
  type Repository,
  type RepositoryId,
  toOldRepositoryId,
  toRepositoryId,
  toRepositoryRoot,
} from "@/workspace/repository";
import { runInCloneTurn } from "@/workspace/storage/clone-turn";
import { listOpenDesigns } from "@/workspace/storage/design-turn";
import {
  flushWorkspace,
  getWorkspaceFilesystem,
  orWhenMissing,
} from "@/workspace/storage/filesystem";
import { readHeadOid, readLog } from "@/workspace/storage/history";
import { takeRemoteVersion } from "@/workspace/storage/rebase";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import {
  countCommitsAhead,
  hasUnsentCommits,
  listBranches,
  readCurrentBranch,
  readRemoteReachableOids,
  readRemoteTrackingOid,
  startOnBranch,
} from "@/workspace/storage/refs";
import {
  assertNoOtherOrigin,
  cloneRepository,
  fetchRemote,
  isCloneOf,
  isPreMigration,
  pushBranch,
  readOrigin,
  removeOrigin,
  writeOrigin,
} from "@/workspace/storage/remote";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { listWorkingPaths, loadGit, readChanges } from "@/workspace/storage/working-tree";
import {
  EMPTY_WORKSPACE,
  listRepositories,
  withRepository,
  type Workspace,
  type WorkspaceRepository,
} from "@/workspace/workspace";

/**
 * A directory is a repository when it has a `.git` in it, and not before. A push that ends after the
 * removal of its repository writes its refs into an empty folder, and that is not one. Where files
 * stand beside a `.git` with no `HEAD` it is one, and damaged: a list must not leave it out in silence.
 */
export const isRepository = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const root = toRepositoryRoot(id);
  const isGitFolder = await fs
    .stat(`${root}/.git`)
    .then((stats) => stats.isDirectory())
    .catch(orWhenMissing(false));
  if (!isGitFolder) return false;

  const hasHead = await fs
    .stat(`${root}/.git/HEAD`)
    .then(() => true)
    .catch(orWhenMissing(false));
  return hasHead || (await fs.readdir(root)).length > 1;
};

/**
 * The origin of a repository, or nothing for one that never reached it.
 *
 * A publish that failed used to leave the origin on the only copy of a design, and no list showed it.
 * Its id still says that it started here.
 */
const readReachedOrigin = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Repository | undefined> =>
  isLocalRepositoryId(id) ? undefined : await readOrigin(workspaceId, id);

export const readWorkspace = async (workspaceId: string): Promise<Workspace> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const names = await fs.readdir("/");

  const found = await Promise.all(
    names.map(async (id): Promise<LocalRepository | undefined> => {
      if (!(await isRepository(workspaceId, id))) return undefined;

      const origin = await readReachedOrigin(workspaceId, id);
      return {
        id,
        name: origin === undefined ? id : origin.projectPath,
      };
    }),
  );

  return found
    .filter((repository) => repository !== undefined)
    .reduce(withRepository, EMPTY_WORKSPACE);
};

/**
 * Whether this browser can read the repository's `HEAD`, the first file every git call reads.
 *
 * Git turns any read error into "Could not find HEAD", so a repository sealed with another key
 * has to be told apart here, before git reads it. Only that key error counts as unreadable.
 */
export const isReadableRepository = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<boolean> =>
  await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(`${toRepositoryRoot(id)}/.git/HEAD`)
    .then(
      () => true,
      (error: unknown) => !(error instanceof WrongKeyError),
    );

/** A repository that this browser cannot read: its name and its design names, from the plain index. */
const readUnreadableRepository = async (
  workspaceId: string,
  repository: LocalRepository,
): Promise<WorkspaceRepository> => {
  const paths = await listWorkingPaths(workspaceId, repository.id);
  const designs = paths.filter(isDesignPath).map(toDesignName).sort();

  return {
    repository: { ...repository, name: designs[0] ?? repository.name },
    origin: undefined,
    designs,
    branch: undefined,
    changedFileCount: 0,
    commitsAhead: 0,
    isReadable: false,
  };
};

/** Whether this copy holds work that its remote does not: an edit, or a commit on any branch. */
export const hasOwnWork = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const [changes, hasUnsent] = await Promise.all([
    readChanges(workspaceId, id),
    hasUnsentCommits(workspaceId, id),
  ]);
  return changes.length > 0 || hasUnsent;
};

/**
 * Every repository, with what is in it and how it stands.
 *
 * In insertion order, which is `readdir`'s and so stable between two reads of
 * an unchanged workspace — the same property `toChanges` sorts for.
 */
export const readRepositories = async (workspaceId: string): Promise<WorkspaceRepository[]> => {
  const repositories = listRepositories(await readWorkspace(workspaceId));

  return await Promise.all(
    repositories.map(async (repository): Promise<WorkspaceRepository> => {
      if (!(await isReadableRepository(workspaceId, repository.id))) {
        return await readUnreadableRepository(workspaceId, repository);
      }

      const branch = await readCurrentBranch(workspaceId, repository.id);
      const [paths, pending, commitsAhead, origin] = await Promise.all([
        listWorkingPaths(workspaceId, repository.id),
        readChanges(workspaceId, repository.id),
        branch === undefined
          ? Promise.resolve(0)
          : countCommitsAhead(workspaceId, repository.id, branch),
        readReachedOrigin(workspaceId, repository.id),
      ]);

      const designs = paths.filter(isDesignPath).map(toDesignName).sort();
      // A repository with no remote has no project path, and its id means nothing to a person.
      const name = origin === undefined ? (designs[0] ?? repository.name) : repository.name;

      return {
        repository: { ...repository, name },
        origin,
        designs,
        branch,
        changedFileCount: pending.length,
        commitsAhead,
        isReadable: true,
      };
    }),
  );
};

/**
 * The repository with no remote that holds a design, by the design's name. A name is unique in a
 * store, so the first one is the one. Repositories with a remote are not looked at: their designs
 * have the repository's own address.
 */
export const findDesignRepository = async (
  workspaceId: string,
  name: string,
): Promise<RepositoryId | undefined> => {
  const designPath = toDesignPath(name);

  for (const repository of listRepositories(await readWorkspace(workspaceId))) {
    const [origin, paths] = await Promise.all([
      readReachedOrigin(workspaceId, repository.id),
      listWorkingPaths(workspaceId, repository.id),
    ]);
    if (origin === undefined && paths.includes(designPath)) return repository.id;
  }
  return undefined;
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
export const removeRepository = async (workspaceId: string, id: RepositoryId): Promise<boolean> =>
  await runInCloneTurn(workspaceId, id, () => removeInCloneTurn(workspaceId, id));

/**
 * `removeRepository`, for a step that has the turn of the clone already. `assertFree` throws in the
 * last moment before the files go.
 */
const removeInCloneTurn = async (
  workspaceId: string,
  id: RepositoryId,
  assertFree?: () => Promise<void>,
): Promise<boolean> =>
  await runInRepositoryTurn(workspaceId, id, async () => {
    await assertFree?.();
    const path = toRepositoryRoot(id);
    await removeTree(workspaceId, path);
    await flushWorkspace(workspaceId);

    return await getWorkspaceFilesystem(workspaceId)
      .promises.readdir(path)
      .then(() => false)
      .catch(() => true);
  });

/** Why this repository cannot be removed now: a tab has a design of it open. */
export const findRemovalBlocker = async (
  workspaceId: string,
  id: RepositoryId,
  { isWaiting }: { isWaiting: boolean } = { isWaiting: true },
): Promise<AppFailure | undefined> => {
  const origin = await readReachedOrigin(workspaceId, id);
  // The turn of a design goes by its address, and a clone can be in an older folder.
  const repositoryId = origin === undefined ? undefined : toRepositoryId(origin);
  const openDesigns = await listOpenDesigns({ workspaceId, repositoryId }, { isWaiting });
  if (openDesigns.length === 0) return undefined;

  // The designs with no remote share one place, so the open one can be of another repository.
  const ownPaths = origin === undefined ? await listWorkingPaths(workspaceId, id) : undefined;
  const open = openDesigns.find(({ designPath }) => ownPaths?.includes(designPath) ?? true);
  if (open === undefined) return undefined;

  const designName = toDesignName(open.designPath);
  return new AppFailure(open.isStillSaving ? "still-saving" : "open-in-another-tab", {
    designName,
  });
};

/**
 * Takes a repository out of this browser because somebody asked for it. It refuses one with a design
 * that a tab has open: the next edit there would write the file again, into a folder with no history.
 *
 * It looks again when its turn has come, because a tab can open a design while it waits. That look
 * does not wait for a page that this tab has left, whose last write waits for the same turn.
 */
export const removeClosedRepository = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<void> => {
  const assertClosed = async (isWaiting: boolean): Promise<void> => {
    const blocker = await findRemovalBlocker(workspaceId, id, { isWaiting });
    if (blocker !== undefined) throw blocker;
  };
  await assertClosed(true);

  const isGone = await runInCloneTurn(workspaceId, id, () =>
    removeInCloneTurn(workspaceId, id, () => assertClosed(false)),
  );
  if (!isGone) throw new AppFailure("storage-failed");
  // A repository that has left this browser is not somewhere anybody was recently.
  removeRecentDesigns(workspaceId, id);
};

const removeTree = async (workspaceId: string, path: string): Promise<void> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  // A listing of a link is the listing of the folder that it names, and nothing there is ours.
  const isFolder = await fs.lstat(path).then(
    (stats) => stats.isDirectory(),
    () => false,
  );
  const names = isFolder ? await fs.readdir(path).catch(() => undefined) : undefined;

  // Not a directory, so it is a file or a link and `unlink` is the whole of it.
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

/**
 * The folder of the clone of this address: the one it has, or the one that a new clone gets. An older
 * folder counts only where the repository in it says that it is this one, and it stays where it is,
 * because it can hold commits that were never sent.
 */
export const findCloneId = async (
  workspaceId: string,
  origin: Repository,
): Promise<RepositoryId> => {
  const oldId = toOldRepositoryId(origin);
  return (await isCloneOf(workspaceId, oldId, origin)) ? oldId : toRepositoryId(origin);
};

export interface OpenedWorkingCopy {
  /** Whether this call cloned the repository, or found one already there. */
  isCloned: boolean;
}

/**
 * Open the working copy, cloning it the first time. Idempotent, which protects uncommitted work: a
 * repository that already has a commit is left as it is, because `clone` into a directory that already
 * holds a repository is an error. Two callers at once take turns, so the second finds the clone of the
 * first, or makes its own where the first one failed. It refuses a folder with another repository.
 *
 * A remote with no commit is not an error: the copy then stands on `branch`, ready for a first commit.
 */
export const ensureClone = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
  branch: string,
): Promise<OpenedWorkingCopy> =>
  await runInCloneTurn(workspaceId, id, async () => {
    await assertNoOtherOrigin(workspaceId, id, origin);
    const isHere = (await readLog(workspaceId, id, 1)).length > 0;
    if (!isHere) await cloneRepository(workspaceId, id, origin, branch);

    await startOnBranch(workspaceId, id, branch);
    return { isCloned: !isHere };
  });

/**
 * Replaces a working copy that this browser made up, from before a copy was a clone, with a clone.
 * Two tabs can both find the old one, and the second must not remove the clone of the first.
 */
export const ensureNoOldCopy = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
  branch: string,
): Promise<void> => {
  await runInCloneTurn(workspaceId, id, async () => {
    if (!(await isPreMigration(workspaceId, id))) return;
    await removeInCloneTurn(workspaceId, id);
    await cloneRepository(workspaceId, id, origin, branch);
  });
};

/**
 * What an update from the remote did to the branch HEAD is on.
 *
 * `kept` is the answer that matters: this copy holds work of its own, so the
 * branch stayed where it was, and the board is where somebody chooses.
 */
export type PullResult = "updated" | "current" | "kept";

/**
 * Fetch, and move the current branch onto the remote's when nothing here
 * would be lost.
 *
 * **The pull that `reconcile` makes for a design on the board, for a clone
 * with no board** (A39). The repository page lists the working tree, and a
 * clone that nobody fetched lists what it held the day it was made. The
 * guard is the binding's: uncommitted work or a commit the remote does not
 * hold keeps the branch where it is, because a reset would drop it.
 */
export const pullBranch = async (workspaceId: string, id: RepositoryId): Promise<PullResult> => {
  await fetchRemote(workspaceId, id);
  return await runInRepositoryTurn(workspaceId, id, () => takeWhatWasFetched(workspaceId, id));
};

const takeWhatWasFetched = async (workspaceId: string, id: RepositoryId): Promise<PullResult> => {
  const branch = await readCurrentBranch(workspaceId, id);
  if (branch === undefined) return "current";

  const [remoteTrackingOid, mine, pending, held] = await Promise.all([
    readRemoteTrackingOid(workspaceId, id, branch),
    readHeadOid(workspaceId, id),
    readChanges(workspaceId, id),
    readRemoteReachableOids(workspaceId, id),
  ]);
  if (remoteTrackingOid === undefined || remoteTrackingOid === mine) return "current";
  const isAhead = mine !== undefined && !held.has(mine);
  if (pending.length > 0 || isAhead) return "kept";

  await takeRemoteVersion(workspaceId, id, branch);
  return "updated";
};

export interface Published {
  /** The branch the commits landed on. */
  branch: string;
  /** The branches with commits that were not sent. Where there is one, the copy here stays. */
  keptBranches: string[];
}

/** The other branches of this repository that hold a commit which `branch` does not. */
const findBranchesBeyond = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string[]> => {
  const { log } = await loadGit();
  const listOids = async (ref: string): Promise<string[]> =>
    (await log({ fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id), ref })).map(
      (entry) => entry.oid,
    );

  const sent = new Set(await listOids(branch));
  const others = (await listBranches(workspaceId, id)).filter((name) => name !== branch);
  const isBeyond = await Promise.all(
    others.map(async (name) => (await listOids(name)).some((oid) => !sent.has(oid))),
  );
  return others.filter((_, index) => isBeyond[index]);
};

/**
 * Sends the current branch to a repository that somebody chose, and lets go of the copy here.
 *
 * That copy is the only one until the push lands, so it goes last, and only where nothing in it is
 * missing from what was sent. It refuses changes that are not committed, because a push sends
 * commits. A copy that stays has no origin, as before: a repository with one is in no list of the
 * designs in this browser.
 */
export const publishTo = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
  defaultBranch: string,
): Promise<Published> => {
  // An edit reaches the disk a moment after somebody makes it.
  await waitForPendingWrites();
  if ((await readChanges(workspaceId, id)).length > 0) {
    const current = await readCurrentBranch(workspaceId, id);
    throw new AppFailure("uncommitted-changes", { branch: current });
  }

  const branch = (await readCurrentBranch(workspaceId, id)) ?? defaultBranch;
  const keptBranches = await findBranchesBeyond(workspaceId, id, branch);

  // The origin first, because `push` reads `remote.origin.url` to know where
  // it is going — recording the address IS the configuration step. A publish that
  // stopped halfway can have left the address of its own choice.
  await removeOrigin(workspaceId, id);
  await writeOrigin(workspaceId, id, origin);
  try {
    await pushBranch(workspaceId, id, branch);
  } catch (error) {
    await removeOrigin(workspaceId, id);
    // The histories have no commit in common, so a second try is refused in the same way.
    const isInUse = ["newer-commits", "unrelated-history"].includes(toAppError(error).code);
    throw isInUse ? new AppFailure("repository-in-use", { branch }) : error;
  }

  if (keptBranches.length > 0) await removeOrigin(workspaceId, id);
  else await removeRepository(workspaceId, id);

  return { branch, keptBranches };
};

export interface RepositoryCopy {
  fromWorkspaceId: string;
  toWorkspaceId: string;
  id: RepositoryId;
}

/**
 * Copy a repository with no remote into another store of this browser, `.git` included, under the
 * same id. Two LightningFS databases cannot share a clone, so the files go one by one, and the
 * target store encrypts them as it writes when it is an account's.
 *
 * It refuses when the target has the repository already, or a design with the name of one in it:
 * a name is unique in a store. It reads every file back before it answers, so a caller that then
 * forgets the source loses nothing.
 */
export const copyRepository = async ({
  fromWorkspaceId,
  toWorkspaceId,
  id,
}: RepositoryCopy): Promise<void> => {
  if (fromWorkspaceId === toWorkspaceId)
    throw new Error("copyRepository: it is in that store already");
  if ((await readReachedOrigin(fromWorkspaceId, id)) !== undefined) {
    throw new Error("copyRepository: a repository with a remote is not copied between stores");
  }
  const target = getWorkspaceFilesystem(toWorkspaceId).promises;
  const root = toRepositoryRoot(id);
  const isTaken = await target.readdir(root).then(
    () => true,
    () => false,
  );
  if (isTaken) throw new Error(`copyRepository: ${id} is in that store already`);

  const designs = (await listWorkingPaths(fromWorkspaceId, id))
    .filter(isDesignPath)
    .map(toDesignName);
  const taken = await Promise.all(designs.map((name) => findDesignRepository(toWorkspaceId, name)));
  const takenName = designs.find((_, index) => taken[index] !== undefined);
  if (takenName !== undefined) {
    throw new AppFailure("name-taken", { designName: takenName });
  }

  const source = getWorkspaceFilesystem(fromWorkspaceId).promises;
  const copied: { path: string; content: Uint8Array }[] = [];
  // In order rather than at once: a folder has to exist before the files in it.
  const copyFolder = async (folder: string): Promise<void> => {
    await target.mkdir(folder);
    for (const name of await source.readdir(folder)) {
      const path = `${folder}/${name}`;
      const stat = await source.lstat(path);
      if (stat.isDirectory()) {
        await copyFolder(path);
      } else if (stat.isFile()) {
        const content = await source.readFile(path);
        await target.writeFile(path, content);
        copied.push({ path, content });
      }
    }
  };
  const copyAndReadBack = async (): Promise<void> => {
    await copyFolder(root);
    await flushWorkspace(toWorkspaceId);
    for (const { path, content } of copied) {
      const readBack = await target.readFile(path);
      const isSame =
        readBack.length === content.length &&
        readBack.every((byte, index) => byte === content[index]);
      if (!isSame) throw new Error(`copyRepository: ${path} did not read back the same`);
    }
  };
  // A copy that stops halfway goes, so the target never holds part of a repository.
  await copyAndReadBack().catch(async (error: unknown) => {
    await removeRepository(toWorkspaceId, id);
    throw error;
  });
};
