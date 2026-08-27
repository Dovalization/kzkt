import {
  originUrl,
  type RepositoryId,
  type RepositoryOrigin,
  repositoryRoot,
} from "@/workspace/repository";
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
export const SNAPSHOT_AUTHOR_EMAIL = "kzkt@localhost";

const SNAPSHOT_AUTHOR = { name: "kzkt", email: SNAPSHOT_AUTHOR_EMAIL };

/** Where the remote-tracking ref for a branch lives. */
const remoteRef = (branch: string): string => `refs/remotes/origin/${branch}`;

/**
 * Where the remote's OWN sha for that same point is kept.
 *
 * A ref outside `refs/heads` and `refs/remotes`, holding an oid this repository
 * does NOT have — `writeRef` checks only that the value is forty hex characters
 * and never that the object is here, which is exactly right for recording what
 * the remote calls a commit whose local twin has a different sha.
 *
 * **It was git config, and `isomorphic-git` silently dropped half the writes.**
 * `kzkt.remote.<branch>` puts the branch name in the config VARIABLE position,
 * and that library validates variable names with `/^[A-Za-z][A-Za-z-]*$/` — no
 * digits, where real git allows `[A-Za-z][A-Za-z0-9-]*`. So `main` was stored
 * and `phase-33-branch-push` was not, with no error: a branch with a number in
 * its name could be committed to and never pushed. Branch names routinely carry
 * digits, slashes and dots, and a ref namespace accepts exactly the characters
 * a branch name does, because they are the same rules. Found by pushing a real
 * branch called `phase-33-branch-push`. `docs/MILESTONE-33.md`
 *
 * Invisible to everything that reads branches: `listBranches` is
 * `refs/heads/*`, and the bundle walks from those, so a ref pointing at an
 * object this repository does not hold never reaches `packObjects`.
 */
const remoteShaRef = (branch: string): string => `refs/kzkt/remote/${branch}`;

/**
 * Where the sha a local commit BECAME on the remote is kept.
 *
 * Keyed by the local oid, which is a 40-character hex string and so a legal ref
 * name component. Same namespace and same reason as `remoteShaRef` above: this
 * holds an oid the repository does not have, and refs take the characters
 * config silently refuses.
 *
 * **The pairing is computed on every push and was thrown away.** `writeCommit`
 * answers with one `{ localOid, sha }` per commit that landed, and only the
 * last was kept — as a branch's tracking pair. Keeping all of them is what lets
 * a history say which commits exist on the remote, and under what name.
 * `docs/BROWSER-GIT.md`
 */
const pushedShaRef = (localOid: string): string => `refs/kzkt/pushed/${localOid}`;

/**
 * The remote's branch, as the server last read it.
 *
 * Whole rather than a sha and a file list as two arguments, because they are
 * one observation taken at one moment: the files are what that commit holds. A
 * caller that could pass one without the other could record a sha for content
 * it never saw.
 */
export interface RemoteState {
  /** The commit the branch is at. Parent for the next push. */
  sha: string;
  /** What that commit holds, byte for byte. Seeds a working copy that has none. */
  files: readonly RemoteFile[];
}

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
 * so a repository that already has a commit is left exactly as it is.
 *
 * **`remote.sha` is recorded on creation ONLY, and that is what keeps a push
 * safe.** The freshest reading of the branch is the one the server took while
 * rendering the page, so overwriting the record with it on every open looks
 * like an improvement — and it is the bug. This copy's unpushed commits were
 * built on the OLD commit; telling the repository the remote is somewhere else
 * would let a replay build them on a stranger's work and silently undo it.
 * Left alone, the record says where this line actually forked, the provider
 * answers `stale`, and the branch having moved is discovered by the write
 * being refused — which `docs/scoping/scope-repo-editing.md` §2.6 argued for as
 * the mechanism rather than the fallback.
 *
 * The snapshot is written to `refs/remotes/origin/<branch>` beside it, because
 * the two are one fact: this commit's content is what the remote had, and that
 * is what the remote called it.
 */
export const openWorkingCopy = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  remote: RemoteState,
): Promise<OpenedWorkingCopy> => {
  await initRepository(workspaceId, id);

  if ((await commits(workspaceId, id, 1)).length > 0) return { created: false };

  await remote.files.reduce(async (written, file) => {
    await written;
    return await writeFile(workspaceId, id, file.path, file.text);
  }, Promise.resolve());

  const oid = await commit(workspaceId, id, snapshotMessage(branch, remote.sha), SNAPSHOT_AUTHOR);
  if (oid !== undefined) await markPushed(workspaceId, id, branch, oid, remote.sha);

  return { created: true };
};

/**
 * Take the remote's newer state, as a commit on this branch.
 *
 * **A fast-forward, and the caller has to have established that it is one.**
 * This writes the remote's files straight over the working tree, so it is only
 * correct where there is nothing to lose — a clean tree and no unpushed
 * commits. `repository-binding.ts` is what asks; making the check here would
 * put the policy in the storage layer and leave the caller unable to say WHY it
 * refused, which is the useful half.
 *
 * The same snapshot shape as opening a working copy, because it is the same
 * fact arriving later: this is what the remote holds, and it is not somebody's
 * work. `undefined` when the remote's bytes are what the tree already had —
 * there is no commit to make, which is git's own answer to a fetch that brings
 * nothing new.
 */
export const fastForward = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  remote: RemoteState,
): Promise<string | undefined> => {
  await remote.files.reduce(async (written, file) => {
    await written;
    return await writeFile(workspaceId, id, file.path, file.text);
  }, Promise.resolve());

  const oid = await commit(workspaceId, id, snapshotMessage(branch, remote.sha), SNAPSHOT_AUTHOR);
  // The sha is recorded even with no commit to point at: the remote moved to a
  // commit whose content we already had, and a push still has to build on it.
  await (oid === undefined
    ? writeRemoteSha(workspaceId, id, branch, remote.sha)
    : markPushed(workspaceId, id, branch, oid, remote.sha));

  return oid;
};

/**
 * What the snapshot commit says it is.
 *
 * Written for somebody reading `git log` months later and finding a commit they
 * did not make at the bottom of it. It has to explain itself there, because
 * that is the only place it will ever be read.
 */
const snapshotMessage = (branch: string, sha: string): string =>
  [
    `Snapshot of ${branch} at ${sha.slice(0, 7)}`,
    "",
    "The state this design was opened at. KZKT wrote this commit, not a person —",
    "it is the base local edits are made against, rather than the repository's",
    "own history.",
  ].join("\n");

/**
 * Record that the remote now holds this local commit's content, and what it
 * calls it.
 *
 * **Two facts, one call, on purpose.** They are halves of one event — a commit
 * landed — and a function that could set either alone is a pair that drifts.
 * Which local commit has been mirrored is what tells a later push where to
 * start; the remote's sha is what that push has to build on. Neither answers
 * the other's question.
 *
 * **The ref stores a LOCAL oid, and that is not a mistake.** Pushing replays
 * commits through the provider's REST API rather than git's wire protocol — no
 * CORS proxy, `docs/MILESTONE-32.md` — so the commit the remote ends up with
 * has a different sha than the one here. Nothing in this product compares shas
 * across that boundary; it keeps both names for one commit, in the two places
 * each name belongs.
 *
 * Same ref the snapshot writes, because it is the same fact.
 */
export const markPushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  localOid: string,
  remoteSha: string,
): Promise<void> => {
  await writeRemoteBase(workspaceId, id, branch, localOid);
  await writeRemoteSha(workspaceId, id, branch, remoteSha);
};

/**
 * The commit this working copy believes the remote is at.
 *
 * Read off `refs/remotes/origin/<branch>`, which is where `openWorkingCopy`
 * put it — so this is git's own answer to the question rather than a second
 * record beside it. `undefined` for a branch no working copy was opened on.
 *
 * It is the boundary of what has not been pushed: everything after it on this
 * branch is work the remote has never seen.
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
    ref: remoteRef(branch),
  }).catch(() => undefined);
};

/**
 * What the remote calls the commit `readRemoteBase` names.
 *
 * The parent for the next push, and `undefined` for a branch the remote has
 * never been asked about — which is exactly the case where the branch has to be
 * created there before anything can land on it.
 */
export const readRemoteSha = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<string | undefined> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: remoteShaRef(branch),
  }).catch(() => undefined);
};

/**
 * Record what a local commit became on the remote.
 *
 * **The one true sha this app can show.** A local oid is not the sha that
 * lands — `push.ts` replays commits and the remote mints its own, and
 * `docs/BROWSER-GIT.md` establishes that no reachable API lets the two be made
 * equal. What IS knowable is the pairing, because the provider answers with it.
 *
 * Separate from `markPushed`, which records a BRANCH's tracking pair. This is
 * per commit, and a push writes one of these for each.
 */
export const markCommitPushed = async (
  workspaceId: string,
  id: RepositoryId,
  localOid: string,
  remoteSha: string,
): Promise<void> => {
  await writeOid(workspaceId, id, pushedShaRef(localOid), remoteSha);
};

/**
 * The remote shas of the commits given, keyed by local oid.
 *
 * Absent rather than `undefined` for a commit that has not been pushed, so a
 * caller distinguishes "landed as X" from "landed nowhere" by presence. Reads
 * are per commit and independent, so they go out together.
 */
export const readPushedShas = async (
  workspaceId: string,
  id: RepositoryId,
  localOids: readonly string[],
): Promise<Map<string, string>> => {
  const { resolveRef } = await import("isomorphic-git");
  const fs = workspaceFilesystem(workspaceId);
  const dir = repositoryRoot(id);

  const pairs = await Promise.all(
    localOids.map(async (localOid) => {
      const sha = await resolveRef({ fs, dir, ref: pushedShaRef(localOid) }).catch(() => undefined);
      return sha === undefined ? undefined : ([localOid, sha] as const);
    }),
  );

  return new Map(pairs.filter((pair) => pair !== undefined));
};

/**
 * Point a branch's remote-tracking ref at a local commit.
 *
 * Not exported: every caller means one of the two things above, and a bare
 * "move this ref" would let one half of a push be recorded without the other.
 */
const writeRemoteBase = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  localOid: string,
): Promise<void> => {
  await writeOid(workspaceId, id, remoteRef(branch), localOid);
};

const writeRemoteSha = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  sha: string,
): Promise<void> => {
  await writeOid(workspaceId, id, remoteShaRef(branch), sha);
};

const writeOid = async (
  workspaceId: string,
  id: RepositoryId,
  ref: string,
  oid: string,
): Promise<void> => {
  const { writeRef } = await import("isomorphic-git");
  await writeRef({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref,
    value: oid,
    force: true,
  });
};

/**
 * Copy a branch's remote-tracking pair onto a branch just started from it.
 *
 * **A new branch inherits the fork point, and that is what makes its first push
 * small.** Without it the push has no boundary and would replay the whole
 * history, snapshot commit and all; with it, the remote already has everything
 * up to the fork and only the work done since has to travel.
 *
 * Both halves or neither. A branch whose source was never pushed has nothing to
 * inherit, and inheriting one half would leave a push with a boundary and no
 * parent to build on.
 */
export const inheritRemoteTracking = async (
  workspaceId: string,
  id: RepositoryId,
  from: string,
  to: string,
): Promise<void> => {
  const [base, sha] = await Promise.all([
    readRemoteBase(workspaceId, id, from),
    readRemoteSha(workspaceId, id, from),
  ]);
  if (base === undefined || sha === undefined) return;

  await markPushed(workspaceId, id, to, base, sha);
};

/**
 * Where a repository lives, as git records it.
 *
 * **`remote.origin.url` and nothing beside it, plus the one fact a URL cannot
 * carry.** Git already stores a remote's address, so a second record of it is a
 * second thing to drift — which is the argument `docs/MILESTONE-33.md` makes
 * for having no workspace manifest at all. What a URL does not say is WHICH
 * provider is on the other end: `https://git.example.com/team/app.git` could be
 * either, and the design route needs to know. That goes in config under a fixed
 * name, which is what config is for, and is not the branch-keyed shape the
 * library's variable-name regex breaks on.
 */
const GIT_PROVIDER_KEY = "kzkt.gitProvider";

/**
 * Record where this working copy came from.
 *
 * Idempotent, and written on every open rather than only on creation: unlike
 * the remote's SHA — where adopting a fresher reading would let a replay build
 * on a stranger's work — an address is not a moving target, and a copy made
 * before this was recorded gets it the next time it is opened.
 */
export const recordOrigin = async (
  workspaceId: string,
  id: RepositoryId,
  origin: RepositoryOrigin,
): Promise<void> => {
  const { setConfig } = await import("isomorphic-git");
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  await setConfig({ ...at, path: "remote.origin.url", value: originUrl(origin) });
  await setConfig({ ...at, path: GIT_PROVIDER_KEY, value: origin.gitProvider });
};

/**
 * Where this repository came from, or nothing for one with no remote.
 *
 * **`undefined` is a real state**, not a missing value: `git init` with no
 * remote is a repository with zero destinations, which is what `scratch` is.
 * A copy made before this was recorded also answers `undefined` and gains an
 * origin the next time its design is opened.
 */
export const readOrigin = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<RepositoryOrigin | undefined> => {
  const { getConfig } = await import("isomorphic-git");
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  const [url, gitProvider] = await Promise.all([
    getConfig({ ...at, path: "remote.origin.url" }).catch(() => undefined),
    getConfig({ ...at, path: GIT_PROVIDER_KEY }).catch(() => undefined),
  ]);
  if (typeof url !== "string" || typeof gitProvider !== "string") return undefined;

  // The inverse of `originUrl`, and deliberately narrow: anything this did not
  // write is not something this can read back, and guessing at a shape it does
  // not recognise would put a wrong link on the workspace page.
  const parsed = /^https:\/\/([^/]+)\/(.+)\.git$/.exec(url);
  const host = parsed?.[1];
  const projectPath = parsed?.[2];
  if (host === undefined || projectPath === undefined) return undefined;

  return { gitProvider, host, projectPath };
};
