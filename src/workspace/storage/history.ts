import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { loadGit, readChanges, readChangesOf, readFileAt } from "@/workspace/storage/working-tree";

import type { FileChange } from "@/workspace/status";
import type { TreeFile } from "@/workspace/storage/tree-files";

export interface CommitAuthor {
  name: string;
  email: string;
}

export interface Commit {
  oid: string;
  message: string;
  author: CommitAuthor;
  /** Git stores seconds, and `readLog` converts them. */
  authoredAtMs: number;
}

/** A file or a link on disk, as git keeps it. A file that was committed before stays as runnable as it was. */
const writeEntry = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  committedMode: string | undefined,
): Promise<TreeFile> => {
  const { writeBlob } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);
  const fullPath = toWorkspacePath(id, path);
  const stats = await fs.promises.lstat(fullPath);
  const isLink = stats.isSymbolicLink();
  // LightningFS writes `a` as `./a`.
  const target = isLink ? (await fs.promises.readlink(fullPath)).replace(/^\.\//, "") : "";
  const blob = isLink
    ? new TextEncoder().encode(target)
    : ((await fs.promises.readFile(fullPath)) as Uint8Array);
  const oid = await writeBlob({ fs, dir: toRepositoryRoot(id), blob });
  if (isLink) return { oid, mode: "120000", type: "blob" };

  const isFileThere = committedMode?.startsWith("100") === true;
  const modeOnDisk = (stats.mode & 0o111) === 0 ? "100644" : "100755";
  return { oid, mode: isFileThere ? committedMode : modeOnDisk, type: "blob" };
};

/**
 * The files of the commit `head` with these changes. Git's index is not asked: it can have a file that
 * somebody else staged, or one of a branch that a switch did not reach, and no list shows those.
 */
const buildTreeWith = async (
  workspaceId: string,
  id: RepositoryId,
  head: string | undefined,
  changes: readonly FileChange[],
): Promise<string> => {
  const { readFilesAt, writeFolder } = await import("@/workspace/storage/tree-files");
  const files = new Map(head === undefined ? [] : await readFilesAt(workspaceId, id, head));
  for (const { path, kind } of changes) {
    if (kind === "deleted") files.delete(path);
    else files.set(path, await writeEntry(workspaceId, id, path, files.get(path)?.mode));
  }
  return await writeFolder(workspaceId, id, [...files]);
};

/**
 * `commit`, for a step that has the turn of the repository already.
 */
export const commitInTurn = async (
  workspaceId: string,
  id: RepositoryId,
  message: string,
  author: CommitAuthor,
  onlyPath?: string,
): Promise<string | undefined> => {
  const { add, commit: writeCommit, remove } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);
  const dir = toRepositoryRoot(id);

  const head = await readHeadOid(workspaceId, id);
  const changes = await (onlyPath === undefined
    ? readChanges(workspaceId, id)
    : readChangesOf(workspaceId, id, onlyPath));
  if (changes.length === 0) return undefined;

  await changes.reduce(async (done, change) => {
    await done;
    return change.kind === "deleted"
      ? await remove({ fs, dir, filepath: change.path })
      : await add({ fs, dir, filepath: change.path });
  }, Promise.resolve());

  const tree = await buildTreeWith(workspaceId, id, head, changes);
  // Git puts the commit on the branch as it is now. Where another tab moved it meanwhile, this tree
  // has the old text of their files, so it is made again on what is there.
  if ((await readHeadOid(workspaceId, id)) !== head) {
    return await commitInTurn(workspaceId, id, message, author, onlyPath);
  }
  const oid = await writeCommit({ fs, dir, message, author, tree });
  await flushWorkspace(workspaceId);
  return oid;
};

/**
 * Commit the working tree, whole.
 *
 * Stages every change first — including deletions, which `add` does not handle
 * and `remove` does. Nothing here stages selectively, which is what makes the
 * changes panel honest: what somebody saw listed is what lands.
 *
 * `onlyPath` leaves the other files as they are, with their changes not committed.
 *
 * Returns the new commit's oid, or `undefined` when there was nothing to commit
 * — an empty commit is not a thing a person meant to make.
 */
export const commit = async (
  workspaceId: string,
  id: RepositoryId,
  message: string,
  author: CommitAuthor,
  onlyPath?: string,
): Promise<string | undefined> =>
  await runInRepositoryTurn(workspaceId, id, () =>
    commitInTurn(workspaceId, id, message, author, onlyPath),
  );

/**
 * A commit message as somebody wrote it, from the way git stores one.
 *
 * Git normalises a message on the way in — trailing whitespace stripped, then
 * exactly one newline — so the newline at the end is storage rather than
 * content. Exported because it is a fact about git's format and two readers
 * need it: the log, and the replay that has to send each commit's own message
 * to a provider. One of them getting it wrong would put a stray blank line at
 * the end of somebody's commit on GitHub.
 *
 * Exactly one, rather than `trimEnd`, because that is exactly what git added.
 */
const toAuthoredMessage = (stored: string): string => stored.replace(/\n$/, "");

/**
 * The log, newest first.
 *
 * Returns `[]` for a repository with no commits rather than throwing, which is
 * what `isomorphic-git` does when `HEAD` resolves to nothing — a repository
 * somebody just created is an ordinary state, not an error.
 */
export const readLog = async (
  workspaceId: string,
  id: RepositoryId,
  depth?: number,
): Promise<Commit[]> => {
  const { log } = await loadGit();
  const entries = await log({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ...(depth === undefined ? {} : { depth }),
  }).catch(() => []);

  return entries.map((entry) => ({
    oid: entry.oid,
    message: toAuthoredMessage(entry.commit.message),
    author: { name: entry.commit.author.name, email: entry.commit.author.email },
    authoredAtMs: entry.commit.author.timestamp * 1000,
  }));
};

/**
 * The commit the current branch points at, or `undefined` before the first one.
 *
 * Cheaper than reading the log for its head, and says what it wants rather than
 * taking the first of something.
 */
export const readHeadOid = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string | undefined> => {
  const { resolveRef } = await loadGit();
  return await resolveRef({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    ref: "HEAD",
  }).catch(() => undefined);
};

/** The commit two lines last had in common, or `undefined` when there is no one answer. */
export const mergeBase = async (
  workspaceId: string,
  id: RepositoryId,
  oids: readonly string[],
): Promise<string | undefined> => {
  const { findMergeBase } = await loadGit();

  const bases = await findMergeBase({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    oids: [...oids],
  }).catch(() => []);

  return bases.length === 1 ? bases[0] : undefined;
};

/**
 * When a file last changed: its own time on the disk where it differs from the last commit,
 * else the time of that commit. A clone writes every file when it is made, so the disk alone
 * would date a design nobody touched to the clone.
 */
export const readFileChangedAtMs = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  text: string,
): Promise<number | undefined> => {
  const [lastCommit] = await readLog(workspaceId, id, 1);
  if (lastCommit) {
    const committed = await readFileAt(workspaceId, id, lastCommit.oid, path);
    if (committed === text) return lastCommit.authoredAtMs;
  }

  const stats = await getWorkspaceFilesystem(workspaceId)
    .promises.stat(`${toRepositoryRoot(id)}/${path}`)
    .catch(() => undefined);
  return stats?.mtimeMs ?? lastCommit?.authoredAtMs;
};
