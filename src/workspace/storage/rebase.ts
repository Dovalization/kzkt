import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import {
  flushWorkspace,
  getWorkspaceFilesystem,
  orWhenMissing,
} from "@/workspace/storage/filesystem";
import { mergeBase, readHeadOid } from "@/workspace/storage/history";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import {
  applyDelta,
  listDelta,
  readFilesAt,
  toDisk,
  type TreeDelta,
  type TreeFile,
  type TreeFiles,
  writeFolder,
} from "@/workspace/storage/tree-files";
import { assertNoLinkOn, findLinkOn, loadGit, readChanges } from "@/workspace/storage/working-tree";

import type { FileChange } from "@/workspace/status";

export interface RebasePlan {
  kind: "clean";
  branch: string;
  /** The files of the branch now, and the ones of the remote. */
  before: TreeFiles;
  theirs: TreeFiles;
  theirOid: string;
  /** The commits that only this copy has, oldest first. */
  commits: readonly { oid: string; delta: TreeDelta }[];
  /** Files that I changed with no commit, and that they deleted. Mine stay on disk. */
  keptPaths: ReadonlySet<string>;
}

export type RebaseOutlook =
  | RebasePlan
  /**
   * Files that both sides changed. `comparablePaths` are the ones that they have too, so a board with
   * that file can show the two versions.
   */
  | { kind: "conflict"; paths: readonly string[]; comparablePaths: readonly string[] }
  /** Two histories with no one commit in common, so nobody can say who changed what. */
  | { kind: "unrelated" };

const LINK_MODE = "120000";
const RUNNABLE_MODE = "100755";

/** What is at a path on disk. A submodule is an empty folder there. */
const readKind = async (
  workspaceId: string,
  fullPath: string,
): Promise<"file" | "folder" | "link" | "nothing"> => {
  const stat = await getWorkspaceFilesystem(workspaceId)
    .promises.lstat(fullPath)
    .catch(orWhenMissing(undefined));
  if (stat === undefined) return "nothing";
  if (stat.isDirectory()) return "folder";
  return stat.isSymbolicLink() ? "link" : "file";
};

/** In place of the name of a file on disk: a link that is not committed is a change like any other. */
const LINK = "link";

/** What git would call the file on disk, or `undefined` where there is none. */
const readFileOid = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const link = await findLinkOn(workspaceId, id, path);
  // Behind a link is no file of this repository.
  if (link !== undefined) return link === path ? LINK : undefined;
  const fullPath = toWorkspacePath(id, path);
  if ((await readKind(workspaceId, fullPath)) !== "file") return undefined;
  const { hashBlob } = await loadGit();
  const content = await getWorkspaceFilesystem(workspaceId).promises.readFile(fullPath);
  return (await hashBlob({ object: content })).oid;
};

/** The commits of this copy since `base`, oldest first, each with what it did to the files. */
const readOwnCommits = async (
  workspaceId: string,
  id: RepositoryId,
  head: string,
  base: string,
) => {
  const { log } = await loadGit();
  const history = await log({ ...toDisk(workspaceId, id), ref: head });
  const baseIndex = history.findIndex(({ oid }) => oid === base);
  const own = history.slice(0, Math.max(baseIndex, 0));
  // One line of commits, each on the one before it. Any other shape goes on top as one commit.
  const isOneLine =
    baseIndex >= 0 &&
    own.every(
      ({ commit }, index) =>
        commit.parent.length === 1 && commit.parent[0] === history[index + 1]?.oid,
    );
  const ownOids = isOneLine ? own.map(({ oid }) => oid).reverse() : [head];
  const trees = await Promise.all(
    [base, ...ownOids].map((oid) => readFilesAt(workspaceId, id, oid)),
  );
  const none: TreeFiles = new Map();
  const commits = ownOids.map((oid, index) => ({
    oid,
    delta: listDelta(trees[index] ?? none, trees[index + 1] ?? none),
  }));
  return { commits, baseFiles: trees[0] ?? none, before: trees.at(-1) ?? none };
};

/** Files that cannot be beside each other: one has the name of a folder that another one is in. */
const listClashes = (paths: ReadonlySet<string>): string[] =>
  [...paths].flatMap((path) => {
    const names = path.split("/");
    const folders = names.map((_, end) => names.slice(0, end).join("/"));
    const above = folders.filter((folder) => paths.has(folder));
    return above.length === 0 ? [] : [path, ...above];
  });

/** The clashes in each commit of mine on top of theirs, and then in the files on disk. */
const listClashesOnTop = (
  before: TreeFiles,
  theirs: TreeFiles,
  deltas: readonly TreeDelta[],
  changes: readonly FileChange[],
): string[] => {
  const tip = { files: theirs };
  const clashes: string[] = [];
  for (const delta of deltas) {
    tip.files = applyDelta(tip.files, delta);
    clashes.push(...listClashes(new Set(tip.files.keys())));
  }
  const onDisk = new Set(tip.files.keys());
  // A file that I deleted comes back where the step writes it.
  const written = new Set(listDelta(before, tip.files).map(({ path }) => path));
  for (const { path, kind } of changes) {
    if (kind !== "deleted") onDisk.add(path);
    else if (!written.has(path)) onDisk.delete(path);
  }
  return [...clashes, ...listClashes(onDisk)];
};

/**
 * What it takes to put the work of this copy on top of the version of the remote, file by file. It
 * changes nothing. `exceptPath` is a file that the caller settles, so mine is left out.
 *
 * Where one side deleted a file and the other changed it, the change stays: nobody loses work, and a
 * file that is back is easier to delete again than one that is gone is to write again.
 */
export const planRebase = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  exceptPath?: string,
): Promise<RebaseOutlook> => {
  const [head, theirOid] = await Promise.all([
    readHeadOid(workspaceId, id),
    readRemoteTrackingOid(workspaceId, id, branch),
  ]);
  if (head === undefined || theirOid === undefined) return { kind: "unrelated" };
  const base = await mergeBase(workspaceId, id, [head, theirOid]);
  if (base === undefined) return { kind: "unrelated" };

  const { commits, baseFiles, before } = await readOwnCommits(workspaceId, id, head, base);
  const theirs = await readFilesAt(workspaceId, id, theirOid);
  const changes = (await readChanges(workspaceId, id)).filter(({ path }) => path !== exceptPath);
  const uncommittedPaths = new Set(changes.map(({ path }) => path));
  const committedPaths = new Set(commits.flatMap(({ delta }) => delta.map(({ path }) => path)));
  if (exceptPath !== undefined) committedPaths.delete(exceptPath);

  const paths = new Set<string>();
  const deletedHere = new Set<string>();
  const keptPaths = new Set<string>();
  for (const { path, file: theirFile } of listDelta(baseFiles, theirs)) {
    const isUncommitted = uncommittedPaths.has(path);
    const myFile = before.get(path);
    const onDisk = isUncommitted ? await readFileOid(workspaceId, id, path) : myFile?.oid;
    // Two questions. A step that stopped halfway leaves their file on disk under a commit of mine.
    const isCommitOther = committedPaths.has(path) && myFile?.oid !== theirFile?.oid;
    const isDiskOther = isUncommitted && onDisk !== theirFile?.oid;
    if (!isCommitOther && !isDiskOther) continue;

    const isDeletedHere = isUncommitted ? onDisk === undefined : myFile === undefined;
    if (isDeletedHere) deletedHere.add(path);
    else if (theirFile !== undefined) paths.add(path);
    else if (isDiskOther) keptPaths.add(path);
  }

  const kept = commits.map(({ oid, delta }) => ({
    oid,
    delta: delta.filter(({ path }) => path !== exceptPath && !deletedHere.has(path)),
  }));
  const deltas = kept.map(({ delta }) => delta);
  const goneHere = new Set(
    changes.filter(({ kind }) => kind === "deleted").map(({ path }) => path),
  );
  for (const path of listClashesOnTop(before, theirs, deltas, changes)) {
    const isMine = committedPaths.has(path) || uncommittedPaths.has(path);
    if (isMine && !goneHere.has(path)) paths.add(path);
  }
  if (paths.size > 0) {
    const comparablePaths = [...paths].filter((path) => theirs.has(path));
    return { kind: "conflict", paths: [...paths], comparablePaths };
  }
  return { kind: "clean", branch, before, theirs, theirOid, commits: kept, keptPaths };
};

/** Whether a folder holds other folders only, at any depth. Git knows none of them. */
const isEmptyFolder = async (workspaceId: string, fullPath: string): Promise<boolean> => {
  if ((await readKind(workspaceId, fullPath)) !== "folder") return false;
  const names = await getWorkspaceFilesystem(workspaceId).promises.readdir(fullPath);
  const inside = names.map((name) => isEmptyFolder(workspaceId, `${fullPath}/${name}`));
  return (await Promise.all(inside)).every(Boolean);
};

/** Takes a folder away with the folders in it, and leaves one that holds anything else as it is. */
const removeEmptyFolder = async (workspaceId: string, fullPath: string): Promise<void> => {
  if (!(await isEmptyFolder(workspaceId, fullPath))) return;
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  for (const name of await disk.readdir(fullPath)) {
    await removeEmptyFolder(workspaceId, `${fullPath}/${name}`);
  }
  await disk.rmdir(fullPath);
};

/** Takes a file away, and the folders that have nothing in them after it. */
const deleteFile = async (workspaceId: string, id: RepositoryId, path: string): Promise<void> => {
  const link = await findLinkOn(workspaceId, id, path);
  if (link !== undefined && link !== path) return;
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  const fullPath = toWorkspacePath(id, path);
  const kind = await readKind(workspaceId, fullPath);
  if (kind === "folder") {
    // As git does: the folder of a submodule stays where somebody put files in it.
    await removeEmptyFolder(workspaceId, fullPath);
  } else if (kind !== "nothing") {
    await disk.unlink(fullPath);
  }
  const folders = path.split("/").slice(0, -1);
  while (folders.length > 0) {
    const folder = toWorkspacePath(id, folders.join("/"));
    const names = await disk.readdir(folder).catch(orWhenMissing(["gone"]));
    if (names.length > 0) return;
    await disk.rmdir(folder);
    folders.pop();
  }
};

const createFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  { oid, mode }: TreeFile,
): Promise<void> => {
  const { readBlob } = await loadGit();
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  const folders = path.split("/").slice(0, -1);
  if (folders.length > 0) await assertNoLinkOn(workspaceId, id, folders.join("/"));
  for (const index of folders.keys()) {
    const folder = toWorkspacePath(id, folders.slice(0, index + 1).join("/"));
    await disk.mkdir(folder).catch((error: unknown) => {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    });
  }
  const fullPath = toWorkspacePath(id, path);
  const { blob } = await readBlob({ ...toDisk(workspaceId, id), oid });
  const kind = await readKind(workspaceId, fullPath);
  if (kind === "folder") await removeEmptyFolder(workspaceId, fullPath);
  // A write to a link goes to the file that it points to.
  const isLinkNext = kind === "file" && mode === LINK_MODE;
  if (kind === "link" || isLinkNext) await disk.unlink(fullPath);
  if (mode === LINK_MODE) {
    await disk.symlink(new TextDecoder().decode(blob), fullPath);
    return;
  }
  await disk.writeFile(fullPath, blob, { mode: mode === RUNNABLE_MODE ? 0o777 : 0o666 });
};

/** Git keeps no file for a submodule, so the one that was there goes. */
const removeFileForSubmodule = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<void> => {
  const kind = await readKind(workspaceId, toWorkspacePath(id, path));
  if (kind === "file" || kind === "link") await deleteFile(workspaceId, id, path);
};

/**
 * Puts the files of the working copy, and the index, where the new commit has them. The next commit is
 * built from the index, so each file is in it with its mode, and a submodule too.
 */
const writeFiles = async (
  workspaceId: string,
  id: RepositoryId,
  delta: TreeDelta,
  keptPaths: ReadonlySet<string>,
): Promise<void> => {
  const { updateIndex } = await loadGit();
  const disk = toDisk(workspaceId, id);
  for (const { path, file } of delta) {
    if (file !== undefined) continue;
    if (!keptPaths.has(path)) await deleteFile(workspaceId, id, path);
    await updateIndex({ ...disk, filepath: path, remove: true, force: true });
  }
  for (const { path, file } of delta) {
    if (file === undefined) continue;
    if (file.type === "blob") await createFile(workspaceId, id, path, file);
    else await removeFileForSubmodule(workspaceId, id, path);
    const mode = Number.parseInt(file.mode, 8);
    await updateIndex({ ...disk, filepath: path, oid: file.oid, mode, add: true });
  }
};

/**
 * Puts the commits of this copy on top of the version of the remote, each with its message and its
 * author. A commit with nothing left in it goes.
 */
export const applyRebase = async (
  workspaceId: string,
  id: RepositoryId,
  { branch, before, theirs, theirOid, commits, keptPaths }: RebasePlan,
): Promise<void> => {
  const { readCommit, writeCommit, writeRef } = await loadGit();
  const disk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };
  const tip = { oid: theirOid, files: theirs };
  for (const { oid, delta } of commits) {
    const files = applyDelta(tip.files, delta);
    if (listDelta(tip.files, files).length === 0) continue;
    const { author, committer, message } = (await readCommit({ ...disk, oid })).commit;
    const tree = await writeFolder(workspaceId, id, [...files]);
    const commit = { author, committer, message, tree, parent: [tip.oid] };
    Object.assign(tip, { oid: await writeCommit({ ...disk, commit }), files });
  }

  // The files first. A tree that is older than its branch reads as a change that takes theirs back.
  await writeFiles(workspaceId, id, listDelta(before, tip.files), keptPaths);
  await writeRef({ ...disk, ref: `refs/heads/${branch}`, value: tip.oid, force: true });
  await flushWorkspace(workspaceId);
};

/**
 * Puts the branch and its files where the remote has them. Commits that only this copy has are on no
 * branch after it, and the caller has kept them. The checkout of isomorphic-git does not do: it leaves
 * a folder that became a file, and it refuses a submodule that did.
 */
export const takeRemoteVersion = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const [head, theirOid] = await Promise.all([
    readHeadOid(workspaceId, id),
    readRemoteTrackingOid(workspaceId, id, branch),
  ]);
  if (theirOid === undefined) return;
  // A clone of a repository that had no commit has no commit either.
  const none: TreeFiles = new Map();
  const before = head === undefined ? none : await readFilesAt(workspaceId, id, head);
  const theirs = await readFilesAt(workspaceId, id, theirOid);
  const plan = { kind: "clean", branch, before, theirs, theirOid, commits: [] } as const;
  await applyRebase(workspaceId, id, { ...plan, keptPaths: new Set() });
};
