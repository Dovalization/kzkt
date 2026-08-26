import { type RepositoryId, repositoryRoot } from "@/workspace/repository";
import { type FileVersions, toChanges } from "@/workspace/status";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { toAuthoredMessage } from "@/workspace/storage/history";
import { readRemoteBase, readRemoteSha } from "@/workspace/storage/working-copy";
import { blobsAt, git } from "@/workspace/storage/working-tree";

type Git = Awaited<ReturnType<typeof git>>;

/**
 * What a push has to carry: the commits the remote has never seen, in order.
 *
 * **Reading only.** Nothing here talks to a provider — it cannot, because a
 * provider needs a credential and a credential lives on the server. This
 * answers what would be sent; `app/designs/repository-actions.ts` sends it.
 *
 * **Push is replay, one remote commit per local commit.** `docs/MILESTONE-32.md`
 * settled that push goes through the provider's REST API rather than git's wire
 * protocol, and `docs/MILESTONE-33.md` settled what that means when more than
 * one commit is outstanding: each one lands under the message it was written
 * with. Sending the tip alone was what the code did before, and it is
 * indistinguishable from replay right up until a push fails — at which point
 * two commits share one push and the first one's message is gone.
 */

/** One local commit, as the remote will have to be told about it. */
export interface PendingCommit {
  /** This repository's name for it. The remote will give it another. */
  oid: string;
  message: string;
  /**
   * The files this commit added or changed, with the contents it holds.
   *
   * A diff against its parent rather than the whole tree, because that is what
   * `writeCommit` means: the provider builds on the parent's tree and overlays
   * these. Sending everything would work and would send a design's whole
   * repository on every commit.
   */
  files: { path: string; text: string }[];
  /**
   * Paths this commit removed.
   *
   * Carried rather than dropped even though nothing can send them yet:
   * `CommitFile` is a path and text, so a deletion is not expressible through
   * the port, and a replay that silently skipped one would put content on the
   * remote that the local commit deleted. The push refuses instead and says
   * which paths — `docs/MILESTONE-33.md` has it as a gate question. Nothing in
   * this product deletes a design file today.
   */
  deletions: string[];
}

/**
 * What this branch owes the remote.
 *
 * Three answers because they need three different things from a caller, and
 * the third is not a failure of the push — it is a branch that has no record of
 * where the remote's copy of this line begins, so there is nothing to build on
 * and nothing to send.
 */
export type UnpushedWork =
  /** The remote has this branch's tip. */
  | { kind: "none" }
  /**
   * These commits, oldest first, onto that remote commit.
   *
   * `parentSha` is `undefined` when the remote has nothing of this line at all
   * — a repository being published for the first time — which is a different
   * thing from not knowing where it begins. Git sends everything reachable for
   * a branch the remote does not have, and so does this.
   */
  | { kind: "pending"; commits: PendingCommit[]; parentSha: string | undefined }
  /**
   * A boundary that cannot be used: a commit WAS tracked and is no longer in
   * this branch's history, so nobody can say what is new. Distinct from having
   * never been tracked, which is `pending` with everything in it.
   */
  | { kind: "no-base" };

/**
 * The commits between the remote-tracking base and the branch tip.
 *
 * Oldest first, which is replay order and the reverse of how git reads a log —
 * stated in the return rather than left to a caller to reverse, because a
 * caller that got it wrong would push a history backwards and every parent
 * would be refused.
 *
 * `readUnpushed` rather than `unpushed`, because it does I/O and every call
 * site wants the noun for the result. `code-style.md`, "Finish The Name".
 */
export const readUnpushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<UnpushedWork> => {
  const [newest, parentSha] = await unpushedEntries(workspaceId, id, branch);
  if (newest === undefined) return { kind: "no-base" };
  if (newest.length === 0) return { kind: "none" };

  const commits = await Promise.all(
    newest.map(async (entry): Promise<PendingCommit> => ({
      oid: entry.oid,
      message: toAuthoredMessage(entry.commit.message),
      ...(await changedFiles(workspaceId, id, entry.oid, entry.commit.parent[0])),
    })),
  );

  return { kind: "pending", commits, parentSha };
};

/**
 * How many commits this branch owes the remote.
 *
 * The log walk without the blob reads, because a count is all the indicator
 * needs and reading every changed file to produce a number would make it cost
 * what a push costs. `0` also covers the branch with no boundary — there is
 * nothing to say about work nobody can measure.
 */
export const countUnpushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const [newest] = await unpushedEntries(workspaceId, id, branch);
  return newest?.length ?? 0;
};

/**
 * The log entries after the remote-tracking base, oldest first, and the remote
 * commit they build on.
 *
 * `undefined` on either side means there is no usable boundary — never tracked,
 * or tracked at a commit that is no longer in this branch's history.
 */
const unpushedEntries = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<[Awaited<ReturnType<Git["log"]>> | undefined, string | undefined]> => {
  const [base, parentSha] = await Promise.all([
    readRemoteBase(workspaceId, id, branch),
    readRemoteSha(workspaceId, id, branch),
  ]);

  const { log } = await git();
  const entries = await log({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: branch,
  }).catch(() => []);

  /*
   * Neither half recorded means nothing of this line has ever been anywhere
   * else, which is a repository being published for the first time. Everything
   * is unpushed, and there is no parent to build the first one on — which is
   * exactly what git does for a branch the remote does not have.
   *
   * Half recorded is a different thing and is NOT this: a working copy from
   * before the sha was kept has a base and no partner, and pairing those two is
   * `reconcile`'s content test rather than a licence to replay the history.
   */
  if (base === undefined && parentSha === undefined) return [entries.slice().reverse(), undefined];
  if (base === undefined || parentSha === undefined) return [undefined, undefined];

  const since = entries.findIndex((entry) => entry.oid === base);
  // Not an ancestor: the branch was reset, or its base belongs to another line.
  if (since === -1) return [undefined, undefined];

  return [entries.slice(0, since).reverse(), parentSha];
};

/**
 * What one commit changed, with the text of every file it wrote.
 *
 * `toChanges` between two blob maps, which is the same comparison the changes
 * panel makes — one commit against its parent instead of the working tree
 * against HEAD. Reusing it is what stops "modified" meaning two things in one
 * codebase.
 */
const changedFiles = async (
  workspaceId: string,
  id: RepositoryId,
  oid: string,
  parent: string | undefined,
): Promise<{ files: { path: string; text: string }[]; deletions: string[] }> => {
  const [after, before] = await Promise.all([
    blobsAt(workspaceId, id, oid),
    // A parentless commit changed everything, against nothing.
    parent === undefined ? new Map<string, string>() : blobsAt(workspaceId, id, parent),
  ]);

  const paths = [...new Set([...before.keys(), ...after.keys()])];
  const changes = toChanges(
    paths.map((path): FileVersions => ({
      path,
      committed: before.get(path),
      working: after.get(path),
    })),
  );

  const { readBlob } = await git();
  const written = changes.filter((change) => change.kind !== "deleted");
  const files = await Promise.all(
    written.map(async (change) => {
      const { blob } = await readBlob({
        fs: workspaceFilesystem(workspaceId),
        dir: repositoryRoot(id),
        oid,
        filepath: change.path,
      });
      return { path: change.path, text: new TextDecoder().decode(blob) };
    }),
  );

  return {
    files,
    deletions: changes.filter((change) => change.kind === "deleted").map((each) => each.path),
  };
};
