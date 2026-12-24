import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import {
  flushWorkspace,
  getWorkspaceFilesystem,
  isMissingPathError,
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
import { loadGit, readChanges } from "@/workspace/storage/working-tree";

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
  /** Files that both sides changed. */
  | { kind: "conflict"; paths: readonly string[] }
  /** Two histories with no one commit in common, so nobody can say who changed what. */
  | { kind: "unrelated" };

const LINK_MODE = "120000";
const RUNNABLE_MODE = "100755";

/** What git would call the file on disk, or `undefined` where there is none. */
const readFileOid = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const { hashBlob } = await loadGit();
  const content = await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(toWorkspacePath(id, path))
    .catch(orWhenMissing(undefined));
  return content === undefined ? undefined : (await hashBlob({ object: content })).oid;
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
  const uncommittedPaths = new Set((await readChanges(workspaceId, id)).map(({ path }) => path));
  if (exceptPath !== undefined) uncommittedPaths.delete(exceptPath);
  const committedPaths = new Set(commits.flatMap(({ delta }) => delta.map(({ path }) => path)));
  if (exceptPath !== undefined) committedPaths.delete(exceptPath);

  const paths: string[] = [];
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
    else if (theirFile !== undefined) paths.push(path);
    else if (isDiskOther) keptPaths.add(path);
  }
  // A file of theirs where I have a folder with something in it that only this disk has.
  const added = listDelta(before, theirs).filter(({ path, file }) => file && !before.has(path));
  for (const { path } of added) {
    const inside = [...uncommittedPaths].find((each) => each.startsWith(`${path}/`));
    if (inside !== undefined) paths.push(inside);
  }
  if (paths.length > 0) return { kind: "conflict", paths };

  const kept = commits.map(({ oid, delta }) => ({
    oid,
    delta: delta.filter(({ path }) => path !== exceptPath && !deletedHere.has(path)),
  }));
  return { kind: "clean", branch, before, theirs, theirOid, commits: kept, keptPaths };
};

/** Takes a file away, and the folders that have nothing in them after it. */
const deleteFile = async (workspaceId: string, id: RepositoryId, path: string): Promise<void> => {
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  await disk.unlink(toWorkspacePath(id, path)).catch((error: unknown) => {
    if (!isMissingPathError(error)) throw error;
  });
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
  for (const index of folders.keys()) {
    const folder = toWorkspacePath(id, folders.slice(0, index + 1).join("/"));
    await disk.mkdir(folder).catch((error: unknown) => {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    });
  }
  const fullPath = toWorkspacePath(id, path);
  const { blob } = await readBlob({ ...toDisk(workspaceId, id), oid });
  if (mode === LINK_MODE) {
    await disk.unlink(fullPath).catch(orWhenMissing(undefined));
    await disk.symlink(new TextDecoder().decode(blob), fullPath);
    return;
  }
  await disk.writeFile(fullPath, blob, { mode: mode === RUNNABLE_MODE ? 0o777 : 0o666 });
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
