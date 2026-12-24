import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import { readKind, writeFiles } from "@/workspace/storage/file-step";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { mergeBase, readHeadOid } from "@/workspace/storage/history";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import {
  applyDelta,
  listDelta,
  readFilesAt,
  toDisk,
  type TreeDelta,
  type TreeFiles,
  writeFolder,
} from "@/workspace/storage/tree-files";
import { findLinkOn, loadGit, readChanges } from "@/workspace/storage/working-tree";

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
 * branch after it, and the caller has kept them.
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
