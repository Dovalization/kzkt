import "client-only";

import { type RepositoryId, repositoryRoot } from "@/workspace/repository";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, commits } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

/**
 * The local repository a remote-backed design is edited in.
 *
 * **"Working copy" is the invariant's own word for this**, not a coinage:
 * invariant 12's amendment turns on it — "a working copy and its remote are ONE
 * home, not two" — and the whole reason a browser repository does not break the
 * one-home rule is that a clone and its origin are one repository in two places.
 * Naming the module after the thing it produces keeps that argument reachable
 * from the code it justifies.
 *
 * **Decided at Phase 32's gate (2026-08-25): every design gets one.** Phase 31
 * edited repository-backed designs over the REST API with no working tree, and
 * leaving that in place would have meant two save models in one app — a design
 * that commits on a timer beside a design that commits when you say so. Folding
 * them together is what lets the cadence apparatus be deleted rather than kept
 * beside its replacement. `docs/MILESTONE-32.md`
 *
 * **This is a snapshot, not a clone, and the difference is the point.** The
 * files are the ones the remote has right now; the history is one commit that
 * says so. Fetching the real history needs the smart-HTTP path or a bulk object
 * fetch, which is much larger than this step — deferred rather than rejected,
 * and Phase 39's conflicts are what will want it, since a true merge base is
 * exactly what a snapshot does not provide.
 */

/**
 * A file as the remote gave it, byte for byte.
 *
 * **Raw text rather than a re-serialised design, deliberately.** Writing the
 * model back out would produce whatever the current formatter produces, so any
 * difference between that and what is committed on the remote would show up as
 * a modification the moment the repository was opened — a diff nobody made,
 * against a file nobody touched. The blob has to hash to what the remote holds.
 */
export interface RemoteFile {
  path: string;
  text: string;
}

/**
 * The author of the one commit nobody wrote.
 *
 * A snapshot is not somebody's work, and attributing it to the signed-in user
 * would put a commit in their name that they did not make. Phase 29's rule —
 * a commit says the USER wrote it — is about commits the user writes.
 */
const SNAPSHOT_AUTHOR = { name: "kzkt", email: "kzkt@localhost" };

/** Where the remote-tracking ref for a branch lives. */
const remoteRef = (branch: string): string => `refs/remotes/origin/${branch}`;

export interface OpenedWorkingCopy {
  /** Whether this call created the repository, or found one already there. */
  created: boolean;
}

/**
 * Open the working copy, creating it from these files the first time.
 *
 * Named for what a caller wants rather than for what happens on the first call:
 * opening is what every caller is doing, and whether that also had to create
 * the repository is the return value rather than the point.
 *
 * **Idempotent, and that is what protects uncommitted work.** Opening a design
 * a second time must not overwrite a working tree somebody has edited since,
 * so a repository that already has a commit is left exactly as it is. What that
 * cannot yet notice is the remote having MOVED — the local copy simply stays
 * the one you have been working in, and reconciling the two is push and pull,
 * which is Phase 33.
 *
 * The snapshot is also written to `refs/remotes/origin/<branch>`, because that
 * is what it means: this is what we believe the remote had. Recording it as a
 * remote-tracking ref rather than in a file keeps it out of the working tree
 * and puts it where a later push already looks.
 */
export const openWorkingCopy = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  files: readonly RemoteFile[],
): Promise<OpenedWorkingCopy> => {
  await initRepository(workspaceId, id);

  if ((await commits(workspaceId, id, 1)).length > 0) return { created: false };

  await files.reduce(async (written, file) => {
    await written;
    return await writeFile(workspaceId, id, file.path, file.text);
  }, Promise.resolve());

  const oid = await commit(workspaceId, id, snapshotMessage(branch), SNAPSHOT_AUTHOR);

  if (oid !== undefined) {
    const { writeRef } = await import("isomorphic-git");
    await writeRef({
      fs: workspaceFilesystem(workspaceId),
      dir: repositoryRoot(id),
      ref: remoteRef(branch),
      value: oid,
      force: true,
    });
  }

  return { created: true };
};

/**
 * What the snapshot commit says it is.
 *
 * Written for somebody reading `git log` months later and finding a commit they
 * did not make at the bottom of it. It has to explain itself there, because
 * that is the only place it will ever be read.
 */
const snapshotMessage = (branch: string): string =>
  [
    `Snapshot of ${branch}`,
    "",
    "The state this design was opened at. KZKT wrote this commit, not a person —",
    "it is the base local edits are made against, rather than the repository's",
    "own history.",
  ].join("\n");

/**
 * Record that the remote now holds this local commit's content.
 *
 * **It stores a LOCAL oid, and that is not a mistake.** Pushing replays commits
 * through the provider's REST API rather than git's wire protocol — no CORS
 * proxy, `docs/MILESTONE-32.md` — so the commit the remote ends up with has a
 * different sha than the one here. Nothing in this product compares shas across
 * that boundary, and what a caller actually needs to know is which local commit
 * has been mirrored. That is the question this answers.
 *
 * Same ref the snapshot writes, because it is the same fact: the local commit
 * whose content the remote has.
 */
export const markPushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  localOid: string,
): Promise<void> => {
  const { writeRef } = await import("isomorphic-git");
  await writeRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: remoteRef(branch),
    value: localOid,
    force: true,
  });
};

/**
 * The commit this working copy believes the remote is at.
 *
 * Read off `refs/remotes/origin/<branch>`, which is where `openWorkingCopy`
 * put it — so this is git's own answer to the question rather than a second
 * record beside it. `undefined` for a branch no working copy was opened on.
 *
 * It is what a push will build on, and what tells a later fetch whether the
 * remote has moved since. Today the only writer is the snapshot commit, which
 * is why that commit is the answer; a real fetch would move this ref and
 * nothing reading it would need to change.
 */
export const remoteBaseOf = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: remoteRef(branch),
  }).catch(() => undefined);
};
