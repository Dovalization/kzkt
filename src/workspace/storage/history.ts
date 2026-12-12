import { type RepositoryId, repositoryRoot } from "@/workspace/repository";
import { flushWorkspace, workspaceFilesystem } from "@/workspace/storage/filesystem";
import { git, readChanges } from "@/workspace/storage/working-tree";

/**
 * A repository's history: making commits, and reading them back.
 *
 * The other half of `working-tree.ts`, and the half with no timer in it.
 * **Committing is an act somebody performs**, which is the whole of Phase 32:
 * Phase 31 had to commit in order to make work durable, because there was no
 * disk, and the cadence apparatus that grew around that — WIP-versus-
 * checkpoint, squashing, a thirty-second debounce, a floor, an arithmetic of
 * content-generating requests per hour — was scaffolding around a missing
 * filesystem. Phase 32
 *
 * Depends on the working tree, never the reverse: a commit has to know what
 * changed, and writing a file does not care that commits exist.
 */

/**
 * Who a commit says wrote it.
 *
 * Phase 29 settled that a commit has to say the USER wrote it rather than a bot,
 * which is Phase 16's authored history translated rather than dropped. A local
 * repository has no token to act under, so the same identity arrives as a value.
 */
export interface CommitAuthor {
  name: string;
  email: string;
}

export interface Commit {
  oid: string;
  message: string;
  author: CommitAuthor;
  /** Seconds since the epoch, which is what git stores. */
  timestamp: number;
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
  const { add, commit: writeCommit, remove } = await git();
  const fs = workspaceFilesystem(workspaceId);
  const dir = repositoryRoot(id);

  const pending = await readChanges(workspaceId, id);
  if (pending.length === 0) return undefined;

  await pending.reduce(async (done, change) => {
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
 * `commits` rather than `log`, which was the first name because `const log =
 * await log(...)` is what every call site wants to write.
 *
 * **That did not actually fix it, and the file below proves so.** `commit`
 * writes `const pending = await changes(...)` because `changes` was already
 * bound by the import — the same shadow, one word over. Renaming the query
 * moves the collision rather than removing it, and the general fix is a
 * convention for query names that this codebase has not settled yet.
 *
 * Returns `[]` for a repository with no commits rather than throwing, which is
 * what `isomorphic-git` does when `HEAD` resolves to nothing — a repository
 * somebody just created is an ordinary state, not an error.
 */
export const commits = async (
  workspaceId: string,
  id: RepositoryId,
  depth?: number,
): Promise<Commit[]> => {
  const { log } = await git();
  const entries = await log({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ...(depth === undefined ? {} : { depth }),
  }).catch(() => []);

  return entries.map((entry) => ({
    oid: entry.oid,
    message: toAuthoredMessage(entry.commit.message),
    author: { name: entry.commit.author.name, email: entry.commit.author.email },
    timestamp: entry.commit.author.timestamp,
  }));
};

/**
 * The commit the current branch points at, or `undefined` before the first one.
 *
 * Cheaper than reading the log for its head, and says what it wants rather than
 * taking the first of something.
 */
export const head = async (workspaceId: string, id: RepositoryId): Promise<string | undefined> => {
  const { resolveRef } = await git();
  return await resolveRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: "HEAD",
  }).catch(() => undefined);
};

/**
 * The commit two lines last had in common, or `undefined` when there is no one
 * answer.
 *
 * **A question that could not be asked before Phase 39.5.** The working copy's
 * history was snapshots and a push replayed commits under new shas, so the two
 * lines shared no commit BY CONSTRUCTION — which is what
 * Phase 39 proved before scoping and what a clone plus a packfile
 * falsified. It costs no request: the fetch that moved the tracking ref brought
 * the objects with it.
 *
 * Two absences, and both are real rather than defensive. **No base at all**
 * means unrelated histories, which after 39.5 is the migration case — a
 * pre-39.5 working copy replaced by a clone. **Several bases** is a criss-cross,
 * and a recursive merge across them is git work a single-file document does not
 * earn. Either way the caller is back to two whole designs, which is the answer
 * that was always available.
 */
export const mergeBase = async (
  workspaceId: string,
  id: RepositoryId,
  oids: readonly string[],
): Promise<string | undefined> => {
  const { findMergeBase } = await git();

  const bases = await findMergeBase({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    oids: [...oids],
  }).catch(() => []);

  return bases.length === 1 ? bases[0] : undefined;
};
