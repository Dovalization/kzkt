import { AppFailure } from "@/shared/errors/app-failure";
import { type RepositoryId, toRepositoryRoot } from "@/workspace/repository";
import { LINK, readFileOid, writeFiles } from "@/workspace/storage/file-step";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { readHeadOid } from "@/workspace/storage/history";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { listDelta, readFilesAt, type TreeFiles } from "@/workspace/storage/tree-files";
import { loadGit, readChanges } from "@/workspace/storage/working-tree";

import type { FileChange } from "@/workspace/status";

/** Refs: where a repository is pointing, and how far it has drifted. */

export const readCurrentBranch = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string | undefined> => {
  const { currentBranch } = await loadGit();
  return (
    (await currentBranch({
      fs: getWorkspaceFilesystem(workspaceId),
      dir: toRepositoryRoot(id),
      fullname: false,
    })) ?? undefined
  );
};

/**
 * Put the current branch under the name `branch`, where the remote has no commit yet.
 *
 * The clone of an empty repository succeeds and stands on `master`, whatever the host calls the
 * default branch, so a push of the host's name found no such branch. A copy from before this was
 * handled can hold commits on `master` that no push took, and they move with the branch.
 *
 * It does nothing where the remote has a branch, or where `branch` is here already.
 */
export const startOnBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const [current, local, remote] = await Promise.all([
    readCurrentBranch(workspaceId, id),
    listBranches(workspaceId, id),
    listRemoteTrackingBranches(workspaceId, id),
  ]);
  const isStarted = current === branch || local.includes(branch) || remote.length > 0;
  if (isStarted) return;

  const { renameBranch, writeRef } = await loadGit();
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  if (current !== undefined && local.includes(current)) {
    await renameBranch({ ...repositoryOnDisk, oldref: current, ref: branch, checkout: true });
  } else {
    await writeRef({
      ...repositoryOnDisk,
      ref: "HEAD",
      value: `refs/heads/${branch}`,
      symbolic: true,
      force: true,
    });
  }
  await flushWorkspace(workspaceId);
};

/** Every branch this repository has, in git's own order. */
export const listBranches = async (workspaceId: string, id: RepositoryId): Promise<string[]> => {
  const { listBranches: read } = await loadGit();
  return await read({ fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) });
};

export const createBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
  from?: string,
): Promise<void> => {
  const current = await readCurrentBranch(workspaceId, id);
  const isFromHead = from === undefined || from === current;

  const { branch } = await loadGit();
  await branch({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: name,
    /*
     * `object` is the start point, and omitting it means HEAD.
     *
     * `checkout` here only rewrites HEAD — it does NOT touch the working tree,
     * which is exactly why branching from where you stand carries uncommitted
     * work along. That makes it wrong for any OTHER start point: HEAD would
     * move to a branch based on somewhere else while the files on disk still
     * belonged to the old one, and every one of them would read as modified.
     * So a branch from elsewhere is created detached and then checked out
     * properly, which is the step that rewrites the files.
     */
    ...(isFromHead ? {} : { object: from }),
    checkout: isFromHead,
  });

  if (!isFromHead) {
    // The branch is made by now, so what fails from here on is the switch alone.
    await checkoutBranch(workspaceId, id, name).catch((error: unknown) => {
      console.error(error);
      throw new AppFailure("branch-not-switched", { branch: name });
    });
  }
  await flushWorkspace(workspaceId);
};

/**
 * Hold a commit on a branch of its own, and stay where you are.
 *
 * The one branch this product makes without moving onto it: a backup, made a
 * moment before a reset would drop the commit. HEAD and the files stay as they
 * are. A branch that already exists is a success, because the caller puts the
 * commit's sha in the name, so the same name holds the same commit.
 */
export const ensureBranchAt = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
  oid: string,
): Promise<void> => {
  const { branch } = await loadGit();
  await branch({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: name,
    object: oid,
    checkout: false,
  }).catch((error: unknown) => {
    if ((error as { code?: string }).code !== "AlreadyExistsError") throw error;
  });
  await flushWorkspace(workspaceId);
};

/**
 * Move to a branch, rewriting the working tree to match it.
 *
 * **It writes over uncommitted work in each file that the two branches have differently.** The caller
 * is responsible for asking first: `readChanges()` answers whether there is anything to lose.
 */
export const checkoutBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<void> => {
  const { branch, resolveRef, writeRef } = await loadGit();
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  // Created at the remote's commit and not at HEAD: branching from where you stand and calling it
  // `sale-prep` would give that name to somebody else's work.
  const held = await listBranches(workspaceId, id);
  if (!held.includes(name)) {
    const remoteTrackingOid = await readRemoteTrackingOid(workspaceId, id, name);
    if (remoteTrackingOid !== undefined)
      await branch({ ...repositoryOnDisk, ref: name, object: remoteTrackingOid, checkout: false });
  }

  const target = `refs/heads/${name}`;
  const [head, oid] = await Promise.all([
    readHeadOid(workspaceId, id),
    resolveRef({ ...repositoryOnDisk, ref: target }),
  ]);
  const none: TreeFiles = new Map();
  const before = head === undefined ? none : await readFilesAt(workspaceId, id, head);
  const after = await readFilesAt(workspaceId, id, oid);

  // The files first: a branch that is ahead of its files reads as a change that takes it back.
  await writeFiles(workspaceId, id, listDelta(before, after), new Set()).catch(
    async (error: unknown) => {
      // Back to this branch, as far as the disk takes it. What it does not take, a second try finds.
      await writeFiles(workspaceId, id, listDelta(after, before), new Set()).catch(() => undefined);
      throw error;
    },
  );
  await writeRef({
    ...repositoryOnDisk,
    ref: "HEAD",
    value: target,
    symbolic: true,
    force: true,
  });
  await flushWorkspace(workspaceId);
};

export const deleteBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<boolean> => {
  const current = await readCurrentBranch(workspaceId, id);
  if (current === name) return false;

  const { deleteBranch: remove } = await loadGit();
  const removed = await remove({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: name,
  })
    .then(() => true)
    .catch(() => false);
  await flushWorkspace(workspaceId);
  return removed;
};

/**
 * The changes that a switch to this branch would write over. A file that is there already as the branch
 * has it is none: a switch that the disk stopped halfway leaves those, and a second try goes on.
 */
export const listWorkUnderSwitch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<FileChange[]> => {
  const changes = await readChanges(workspaceId, id);
  const target =
    (await readBranchTip(workspaceId, id, name)) ??
    (await readRemoteTrackingOid(workspaceId, id, name));
  if (changes.length === 0 || target === undefined) return changes;

  const files = await readFilesAt(workspaceId, id, target);
  const areThere = await Promise.all(
    changes.map(async ({ path }) => {
      const file = files.get(path);
      const onDisk = await readFileOid(workspaceId, id, path);
      if (onDisk === LINK) return file?.mode === "120000";
      return onDisk === (file?.type === "blob" ? file.oid : undefined);
    }),
  );
  return changes.filter((_, index) => !areThere[index]);
};

/**
 * What honouring an address did, or why it could not.
 *
 * Named rather than a boolean because the three failures want three different
 * answers: a branch that does not exist is a bad address and the caller sends
 * you back to the default, uncommitted work is a refusal to destroy it and the
 * caller says so, and being there already is not a failure at all.
 */
export type BranchArrival = "moved" | "already" | "missing" | "uncommitted";

/**
 * Put the working copy on the branch an address names, if it can.
 *
 * **The URL is what says which branch the canvas is on** — `?branch=scale-up`,
 * and omitting it means `main`. That makes a design's address complete: it
 * names the repository, the file AND the version, so a link carries all three.
 * What it costs is that HEAD stops being the authority, which is why this
 * exists rather than the working copy simply staying where it was.
 *
 * **Uncommitted work is refused rather than honoured.** Checking out rewrites the
 * files, so obeying the address there would discard uncommitted work to satisfy
 * a query string. The canvas stays where the work is, and the caller says which
 * branch that actually is.
 */
export const ensureOnBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<BranchArrival> =>
  await runInRepositoryTurn(workspaceId, id, () => arriveOnBranch(workspaceId, id, name));

const arriveOnBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<BranchArrival> => {
  const current = await readCurrentBranch(workspaceId, id);
  if (current === name) return "already";

  /*
   * **The union, because a clone knows branches this copy has never been on.**
   * Asking only for local branches would report `missing` for a branch the
   * remote plainly has, which is a link that works for the person who created
   * it and 404s for everybody else. `checkoutBranch` creates the local branch
   * at the remote's commit when it gets there.
   */
  const [held, theirs] = await Promise.all([
    listBranches(workspaceId, id),
    listRemoteTrackingBranches(workspaceId, id),
  ]);
  if (!held.includes(name) && !theirs.includes(name)) return "missing";

  // `readChanges`, and not `statusMatrix`: the checkout below is forced, and CLAUDE.md says
  // why `statusMatrix` can call an edit clean.
  if ((await listWorkUnderSwitch(workspaceId, id, name)).length > 0) return "uncommitted";

  await checkoutBranch(workspaceId, id, name);
  return "moved";
};

/** Puts a branch back at a commit that it had, and leaves the files as they are. */
export const moveBranchTo = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  oid: string,
): Promise<void> => {
  const { writeRef } = await loadGit();
  await writeRef({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: `refs/heads/${branch}`,
    value: oid,
    force: true,
  });
  await flushWorkspace(workspaceId);
};

/** The commit of a branch in this browser, or `undefined` where it has none of that name. */
export const readBranchTip = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: `refs/heads/${branch}`,
  }).catch(() => undefined);
};

export const readRemoteTrackingOid = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: `refs/remotes/origin/${branch}`,
  }).catch(() => undefined);
};

/** The commit of each branch of the remote, as of the last fetch. */
export const readRemoteTrackingOids = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string[]> => {
  const branches = await listRemoteTrackingBranches(workspaceId, id);
  const oids = await Promise.all(
    branches.map((branch) => readRemoteTrackingOid(workspaceId, id, branch)),
  );
  return oids.filter((oid) => oid !== undefined);
};

export const readRemoteReachableOids = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Set<string>> => {
  const { listRefs, log } = await loadGit();
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  const refs = await listRefs({ ...repositoryOnDisk, filepath: "refs/remotes/origin" }).catch(
    () => [],
  );
  const histories = await Promise.all(
    refs.map(
      async (ref) =>
        await log({ ...repositoryOnDisk, ref: `refs/remotes/origin/${ref}` }).catch(() => []),
    ),
  );

  return new Set(histories.flat().map((entry) => entry.oid));
};

export const countCommitsAhead = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const { log } = await loadGit();

  const mine = await log({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: branch,
  }).catch(() => []);
  if (mine.length === 0) return 0;

  const held = await readRemoteReachableOids(workspaceId, id);
  return mine.filter((entry) => !held.has(entry.oid)).length;
};

/**
 * Whether a branch of this copy, the current one or another, has a commit that the remote did not
 * have at the last fetch. A branch whose commit cannot be read counts as one, because nobody can say
 * that the remote has it.
 */
export const hasUnsentCommits = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const [branches, held] = await Promise.all([
    listBranches(workspaceId, id),
    readRemoteReachableOids(workspaceId, id),
  ]);
  const tips = await Promise.all(branches.map((branch) => readBranchTip(workspaceId, id, branch)));
  return tips.some((tip) => tip === undefined || !held.has(tip));
};

/**
 * The branches the remote had, as of the last fetch. `HEAD` is dropped because it is a symbolic ref:
 * deleting it would delete whatever it points at.
 */
export const listRemoteTrackingBranches = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string[]> => {
  const { listBranches } = await loadGit();

  const found = await listBranches({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    remote: "origin",
  }).catch(() => []);

  return found.filter((name) => name !== "HEAD");
};

export const countCommitsBehind = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const { log } = await loadGit();
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  const remoteTrackingOid = await readRemoteTrackingOid(workspaceId, id, branch);
  if (remoteTrackingOid === undefined) return 0;

  const theirs = await log({ ...repositoryOnDisk, ref: remoteTrackingOid }).catch(() => []);
  const mine = new Set(
    (await log({ ...repositoryOnDisk, ref: branch }).catch(() => [])).map((e) => e.oid),
  );

  return theirs.filter((entry) => !mine.has(entry.oid)).length;
};
