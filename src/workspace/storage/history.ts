import { type RepositoryId, toRepositoryRoot } from "@/workspace/repository";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { loadGit, readChanges, readFileAt } from "@/workspace/storage/working-tree";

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

/**
 * Commit the working tree, whole.
 *
 * Stages every change first — including deletions, which `add` does not handle
 * and `remove` does. Nothing here stages selectively, which is what makes the
 * changes panel honest: what somebody saw listed is what lands.
 *
 * Returns the new commit's oid, or `undefined` when there was nothing to commit
 * — an empty commit is not a thing a person meant to make.
 */
export const commit = async (
  workspaceId: string,
  id: RepositoryId,
  message: string,
  author: CommitAuthor,
): Promise<string | undefined> => {
  const { add, commit: writeCommit, remove } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);
  const dir = toRepositoryRoot(id);

  const changes = await readChanges(workspaceId, id);
  if (changes.length === 0) return undefined;

  await changes.reduce(async (done, change) => {
    await done;
    return change.kind === "deleted"
      ? await remove({ fs, dir, filepath: change.path })
      : await add({ fs, dir, filepath: change.path });
  }, Promise.resolve());

  const oid = await writeCommit({ fs, dir, message, author });
  await flushWorkspace(workspaceId);
  return oid;
};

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
