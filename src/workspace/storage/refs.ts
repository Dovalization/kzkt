import { type RepositoryId, repositoryRoot } from "@/workspace/repository";
import { flushWorkspace, workspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit as makeCommit } from "@/workspace/storage/history";
import { git, writeFile } from "@/workspace/storage/working-tree";

/**
 * Refs: where a repository is pointing, and how far it has drifted.
 *
 * **Three modules became this one when the substrate changed.** The branch
 * operations were here already. `readRemoteBase` arrived from the working-copy
 * module Phase 39.5 dissolved, where it sat
 * beside a snapshot because the value it read was a local oid standing in for a
 * remote sha; it reads `refs/remotes/origin/<branch>` and always did, so once
 * that ref held git's own answer it was simply a ref read. And the unpushed
 * arithmetic arrived because "how many commits does this branch owe" stopped being
 * a question about a replay and became a question about two refs.
 *
 * A module named for pushing that could not push was the clearest sign the
 * layout described a substrate that no longer existed. Phase 39.5
 *
 * The third concern beside the working tree and the history, and it is a
 * concern rather than a convenience: a branch is a pointer into history, and a
 * checkout moves that pointer AND rewrites the files. Neither of the other two
 * modules owns both halves, so this owns the operation that spans them.
 *
 * **Free once there is a repository, which is the point** — this whole module is
 * thin because git already does it. Phase 32 replaced a session that "edits on a
 * branch" as a metaphor with one where a branch is a branch, and the measure of
 * that is how little had to be written here. Phase 32
 */

/**
 * The branch HEAD is on, or `undefined` on a detached HEAD or an empty
 * repository.
 *
 * `readCurrentBranch` rather than `currentBranch`, because the latter is the
 * name every caller wants for the RESULT — the collision `code-style.md` records
 * under "Finish The Name", and the reason a query that does I/O leads with a
 * verb here.
 */
export const readCurrentBranch = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string | undefined> => {
  const { currentBranch } = await git();
  return (
    (await currentBranch({
      fs: workspaceFilesystem(workspaceId),
      dir: repositoryRoot(id),
      fullname: false,
    })) ?? undefined
  );
};

/** Every branch this repository has, in git's own order. */
export const listBranches = async (workspaceId: string, id: RepositoryId): Promise<string[]> => {
  const { listBranches: read } = await git();
  return await read({ fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) });
};

/**
 * Start a branch here, and move onto it.
 *
 * `checkout: true` rather than a separate call: branching without moving is a
 * thing git can do and nothing in this product wants — you branch because you
 * are about to work somewhere else.
 *
 * **It inherits the source branch's remote-tracking pair, and that is what
 * makes its first push small.** A new branch with no boundary would have every
 * commit in its history counted as unpushed — the snapshot commit included —
 * so pushing it would replay the whole thing onto a remote that already has all
 * but the last few. Inheriting says what is true: the remote holds everything
 * up to the fork, under the name the source branch was last pushed at, and only
 * the work done since has to travel.
 */
export const createBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
  from?: string,
): Promise<void> => {
  const current = await readCurrentBranch(workspaceId, id);
  const isFromHead = from === undefined || from === current;

  const { branch } = await git();
  await branch({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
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

  if (!isFromHead) await checkoutBranch(workspaceId, id, name);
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
export const keepBranchAt = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
  oid: string,
): Promise<void> => {
  const { branch } = await git();
  await branch({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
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
 * **This overwrites uncommitted work, exactly as `git checkout` does.** The
 * caller is responsible for asking first — `changes()` answers whether there is
 * anything to lose, and the panel that offers this has to use it. Making the
 * operation refuse instead was the alternative and was declined: a checkout that
 * silently does something other than what git's does is a worse surprise than
 * one that does what its name says.
 */
export const checkoutBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<void> => {
  const { branch, checkout } = await git();
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  /*
   * **A branch this copy does not have yet, but the remote does.** `git checkout
   * <name>` creates a local branch tracking `origin/<name>`, and a clone brings
   * every remote ref — so the picker can offer branches nobody here has ever
   * been on, which is the gap Phase 38.5 left and a whole superseded Phase 39.5
   * was scoped to close by asking the provider for a list.
   *
   * Created at the remote's commit rather than at HEAD. Branching from wherever
   * you happen to be standing and calling it `sale-prep` would produce a branch
   * with that name holding somebody else's work.
   */
  const held = await listBranches(workspaceId, id);
  if (!held.includes(name)) {
    const theirs = await readRemoteBase(workspaceId, id, name);
    if (theirs !== undefined) await branch({ ...at, ref: name, object: theirs, checkout: false });
  }

  await checkout({ ...at, ref: name, force: true });
  await flushWorkspace(workspaceId);
};

/**
 * Undo a commit by making another one that reverses it.
 *
 * **git's revert, not Phase 15's.** They are different operations and the
 * difference is the phase's own decision: `revertCommand` undoes "scaled DB to
 * 9" semantically, because commands carry inverses, and it lives in the editor
 * and dies with the session. This reverses a TEXT diff and lives in the history
 * forever. Keeping both as durable records is two accounts of what happened that
 * have to agree, which is the sync-bug factory one layer down.
 *
 * `isomorphic-git` has no `revert`, so this is the operation spelled out: read
 * the commit's parent, restore the file to what it held there, and commit that.
 * One file, because a design is one file — the general case would need a merge.
 */
export const revertCommit = async (
  workspaceId: string,
  id: RepositoryId,
  // The leading pair stays positional, as it is on every function in this file.
  // What follows it was three bare strings a caller could transpose (CS015).
  reversal: {
    /** The commit being undone. */
    oid: string;
    /** The one file to restore, since a design is one file. */
    path: string;
    /** What the reversing commit says. */
    message: string;
    author: { name: string; email: string };
  },
): Promise<string | undefined> => {
  const { oid, path, message, author } = reversal;
  const { readBlob, readCommit } = await git();
  const fs = workspaceFilesystem(workspaceId);
  const dir = repositoryRoot(id);

  const { commit } = await readCommit({ fs, dir, oid });
  const [parent] = commit.parent;
  if (parent === undefined) return undefined;

  const before = await readBlob({ fs, dir, oid: parent, filepath: path }).catch(() => undefined);
  if (before === undefined) return undefined;

  await writeFile(workspaceId, id, path, new TextDecoder().decode(before.blob));
  return await makeCommit(workspaceId, id, message, author);
};

/**
 * Delete a branch, and refuse the two cases that would lose work silently.
 *
 * **The current branch is refused**, because git refuses it too: deleting the
 * ref HEAD points at leaves a repository with no branch, and the working tree
 * still full of its files. Switch first, which is the same order `git branch
 * -d` asks for.
 *
 * **A branch that is not merged anywhere is not refused**, and that is the one
 * place this departs from `git branch -d` — it asks for `-D` there. A design's
 * branches are not reviewed and merged the way code's are, so "unmerged" is the
 * ordinary state rather than a warning, and refusing would make the control
 * useless on exactly the branches somebody wants to tidy. What answers for it
 * is the CALLER: the panel confirms first, and says the commits go with it.
 *
 * Returns whether anything was deleted, so a caller can tell "gone" from "was
 * never there" without reading the error.
 */
export const deleteBranch = async (
  workspaceId: string,
  id: RepositoryId,
  name: string,
): Promise<boolean> => {
  const current = await readCurrentBranch(workspaceId, id);
  if (current === name) return false;

  const { deleteBranch: remove } = await git();
  const removed = await remove({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: name,
  })
    .then(() => true)
    .catch(() => false);
  await flushWorkspace(workspaceId);
  return removed;
};

/**
 * What honouring an address did, or why it could not.
 *
 * Named rather than a boolean because the three failures want three different
 * answers: a branch that does not exist is a bad address and the caller sends
 * you back to the default, a dirty tree is a refusal to destroy work and the
 * caller says so, and being there already is not a failure at all.
 */
export type BranchArrival = "moved" | "already" | "missing" | "dirty";

/**
 * Put the working copy on the branch an address names, if it can.
 *
 * **The URL is what says which branch the canvas is on** — `?branch=scale-up`,
 * and omitting it means `main`. That makes a design's address complete: it
 * names the repository, the file AND the version, so a link carries all three.
 * What it costs is that HEAD stops being the authority, which is why this
 * exists rather than the working copy simply staying where it was.
 *
 * **A dirty tree is refused rather than honoured.** Checking out rewrites the
 * files, so obeying the address there would discard uncommitted work to satisfy
 * a query string. The canvas stays where the work is, and the caller says which
 * branch that actually is.
 */
export const ensureOnBranch = async (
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
    remoteBranches(workspaceId, id),
  ]);
  if (!held.includes(name) && !theirs.includes(name)) return "missing";

  const { statusMatrix } = await git();
  const rows = await statusMatrix({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
  });
  if (rows.some(([, head, workdir, stage]) => head !== workdir || head !== stage)) return "dirty";

  await checkoutBranch(workspaceId, id, name);
  return "moved";
};

/**
 * Move a branch onto what the remote holds, discarding what it held instead.
 *
 * **`git reset --hard origin/<branch>`, and it is deliberately local.** The
 * objects are already here — whoever detected the divergence fetched them, and
 * a fetch is what made the comparison possible — so taking the remote's version
 * needs no second request. That matters for more than latency: fetching again
 * here could land a NEWER commit than the one somebody was shown and agreed to
 * take, which would make the dialog's figures a description of something else.
 *
 * `undefined` when the remote has no such branch, which is a local-only branch
 * and has nothing to be reset to.
 */
export const resetToRemoteBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { checkout, resolveRef, writeRef } = await git();
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  const theirs = await resolveRef({ ...at, ref: `refs/remotes/origin/${branch}` }).catch(
    () => undefined,
  );
  if (theirs === undefined) return undefined;

  await writeRef({ ...at, ref: `refs/heads/${branch}`, value: theirs, force: true });
  // `force`, because the point is to overwrite the working tree. The caller has
  // kept what is worth keeping: `conflict-resolution.ts` puts a commit only
  // this browser has on a backup branch first.
  await checkout({ ...at, ref: branch, force: true });
  await flushWorkspace(workspaceId);

  return theirs;
};

/**
 * The commit the remote is at on this branch, as of the last fetch.
 *
 * **Git's own ref, holding git's own sha.** Both halves of that changed in
 * Phase 39.5 and the function did not: it read `refs/remotes/origin/<branch>`
 * before, but the value there was a LOCAL oid — the commit whose content the
 * remote was believed to hold — because a replayed push minted a different sha
 * on the other side and nothing could compare the two. A clone writes the
 * remote's actual sha, so this is now the same answer `git rev-parse
 * origin/<branch>` gives, and comparing it to a sha from the provider is a
 * comparison rather than a category error.
 *
 * `undefined` for a branch the remote has never had, which is a local-only
 * branch and is a real state rather than a missing one.
 */
export const readRemoteBase = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: `refs/remotes/origin/${branch}`,
  }).catch(() => undefined);
};

/**
 * Every commit the remote is known to hold, across all of its branches.
 *
 * **The union rather than one branch's tracking ref**, and the difference is a
 * behaviour the old substrate had to fake. A branch started here has no
 * upstream until it is pushed, so asking only for ITS ref would report a branch
 * identical to `main` as owing its entire history — which is why there used to
 * be an `inheritRemoteTracking` that copied a fork point onto a new branch so
 * its first push would be small. Git does not need telling: an object the
 * remote has on any branch is an object it has.
 *
 * Reachability, not ref equality, because that is what a push negotiates over.
 */
export const remoteHeldOids = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Set<string>> => {
  const { listRefs, log } = await git();
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  const refs = await listRefs({ ...at, filepath: "refs/remotes/origin" }).catch(() => []);
  const histories = await Promise.all(
    refs.map(
      async (ref) => await log({ ...at, ref: `refs/remotes/origin/${ref}` }).catch(() => []),
    ),
  );

  return new Set(histories.flat().map((entry) => entry.oid));
};

/**
 * How many commits this branch has that the remote does not.
 *
 * **Counted against the objects rather than against a recorded boundary**,
 * which is the difference true shas make. The old version walked to a tracking
 * ref holding a LOCAL oid and had a third answer — `no-base`, for a boundary
 * that was no longer in the branch's history and so could not be used. There is
 * no such state now: a diverged branch simply answers with the commits that are
 * only here, which is both the true count and what a push would send.
 */
export const countUnpushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const { log } = await git();

  const mine = await log({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: branch,
  }).catch(() => []);
  if (mine.length === 0) return 0;

  const held = await remoteHeldOids(workspaceId, id);
  return mine.filter((entry) => !held.has(entry.oid)).length;
};

/**
 * The branches the remote had, as of the last fetch.
 *
 * **A local read, where this was a provider round trip.** Phase 38.5 asked
 * GitHub for this list and had to choose a refresh cadence for it; a clone
 * writes `refs/remotes/origin/*` and a fetch keeps it current, so the question
 * is answered from disk. That the answer is only as fresh as the last fetch is
 * not a regression — it is what `git branch -r` means, and what every git
 * client shows.
 *
 * `HEAD` is dropped because it is a symbolic ref naming the default branch
 * rather than a branch of its own, and offering to delete it would be offering
 * to delete whatever it points at.
 */
export const remoteBranches = async (workspaceId: string, id: RepositoryId): Promise<string[]> => {
  const { listBranches } = await git();

  const found = await listBranches({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    remote: "origin",
  }).catch(() => []);

  return found.filter((name) => name !== "HEAD");
};

/**
 * How many commits the remote has on this branch that are not here.
 *
 * **The `↓N` Phase 38.5 deferred**, and the reason it was deferred is gone: it
 * needed a provider comparison and a cadence to refresh it, and it is now the
 * mirror image of `countUnpushed` over refs this repository already holds.
 *
 * Zero for a branch the remote does not have, which is a local-only branch —
 * there is nothing to be behind.
 */
export const countIncoming = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const { log } = await git();
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  const base = await readRemoteBase(workspaceId, id, branch);
  if (base === undefined) return 0;

  const theirs = await log({ ...at, ref: base }).catch(() => []);
  const mine = new Set((await log({ ...at, ref: branch }).catch(() => [])).map((e) => e.oid));

  return theirs.filter((entry) => !mine.has(entry.oid)).length;
};
