import "client-only";

import { AppFailure } from "@/shared/errors/app-failure";
import { SESSION_READ_PATH } from "@/shared/infra/session-read";
import {
  type Repository,
  type RepositoryId,
  toRemoteUrl,
  toRepositoryRoot,
} from "@/workspace/repository";
import { toAnswerReadingHttp } from "@/workspace/storage/answer-reading-http";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { listRemoteTrackingBranches, readRemoteReachableOids } from "@/workspace/storage/refs";
import { SILENCE_LIMIT_MS, toSilenceLimitedHttp } from "@/workspace/storage/silence-limit";
import { loadGit } from "@/workspace/storage/working-tree";

/**
 * Everything this repository does over the wire.
 *
 * No credential is passed, by design: do not add an `onAuth` callback. The token lives in the session
 * and the proxy adds it server-side, so the browser never holds it.
 */

/**
 * The same-origin route that carries git's smart-HTTP.
 *
 * `isomorphic-git` builds `${corsProxy}/${url without its scheme}`, so a URL of
 * `https://github.com/owner/repo.git` becomes
 * `/api/git/github.com/owner/repo.git/info/refs` — which is the shape
 * `app/api/git/[...path]` reads, and the reason that route's guards are written
 * against segments rather than against a string.
 */
export const GIT_PROXY = "/api/git";

const sessionRead = { pending: undefined as Promise<void> | undefined };

/**
 * Asks the session endpoint first, so a credential that is due is refreshed before the proxy reads
 * it. The proxy reads the cookie, and only the session endpoint refreshes it and writes it back.
 * One read at a time for each tab. A failed read changes nothing: the proxy still answers. ADR-051.
 */
const refreshSession = (): Promise<void> => {
  sessionRead.pending ??= fetch(SESSION_READ_PATH, {
    cache: "no-store",
    // Every git operation waits for this one read, so it has the same limit.
    signal: AbortSignal.timeout(SILENCE_LIMIT_MS),
  })
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      sessionRead.pending = undefined;
    });
  return sessionRead.pending;
};

/** The web `HttpClient`, lazily, for the same reason `loadGit()` is lazy. Once per operation. */
const loadWebHttp = async () => {
  await refreshSession();
  const { Errors } = await loadGit();
  const { default: http } = await import("isomorphic-git/http/web");
  return toAnswerReadingHttp(toSilenceLimitedHttp(http), Errors.HttpError);
};

export const cloneRepository = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
  branch: string,
): Promise<void> => {
  const { clone } = await loadGit();

  await clone({
    fs: getWorkspaceFilesystem(workspaceId),
    http: await loadWebHttp(),
    dir: toRepositoryRoot(id),
    url: toRemoteUrl(origin),
    corsProxy: GIT_PROXY,
    ref: branch,
    singleBranch: false,
  });
  await flushWorkspace(workspaceId);
};

/**
 * Bring the remote's refs and objects up to date, without touching the tree.
 *
 * A fetch and not a pull: what to DO about a remote that moved is a decision
 * with three answers and a dialog behind it, and a storage function that
 * quietly merged would be making it. This only ever adds objects and moves
 * `refs/remotes/origin/*`, so it is safe to call over uncommitted work.
 */
export const fetchRemote = async (workspaceId: string, id: RepositoryId): Promise<void> => {
  const { fetch: fetchRefs } = await loadGit();

  await fetchRefs({
    fs: getWorkspaceFilesystem(workspaceId),
    http: await loadWebHttp(),
    dir: toRepositoryRoot(id),
    corsProxy: GIT_PROXY,
    singleBranch: false,
    prune: true,
  });
  await flushWorkspace(workspaceId);
};

/**
 * The namespace the old substrate kept its fiction in.
 *
 * `refs/kzkt/remote/<branch>` held what the remote called a commit whose local
 * twin had a different sha, and `refs/kzkt/pushed/<oid>` held the pairing per
 * commit. Both exist only because a replayed push mints new shas, so both are
 * meaningless once a push sends a packfile.
 */
const FICTION_NAMESPACE = "refs/kzkt";

export const isPreMigration = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const { listRefs } = await loadGit();

  const refs = await listRefs({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    filepath: FICTION_NAMESPACE,
  }).catch(() => []);

  return refs.length > 0;
};

/**
 * A push that the remote's commits refuse, in the app's words: git's own tell a person to force it.
 *
 * Git looks for the remote's commit in this copy before it sends, and where somebody else pushed
 * first the copy does not have it. That is the same refusal, and not a thing that is missing.
 */
const toRefusedPush = async (error: unknown): Promise<unknown> => {
  const { code, data } = (error ?? {}) as { code?: string; data?: { what?: string } };
  const isUnknownCommit = code === "NotFoundError" && /^[0-9a-f]{40}$/.test(data?.what ?? "");
  if (code !== "PushRejectedError" && !isUnknownCommit) return error;

  const { Errors } = await loadGit();
  const refusal = new Errors.PushRejectedError("not-fast-forward");
  refusal.message = "The repository has commits that this copy does not have.";
  return refusal;
};

/** Whether the remote has no branch, asked of the remote itself. */
const isRemoteEmpty = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const { getConfig, listServerRefs } = await loadGit();
  const url = (await getConfig({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    path: "remote.origin.url",
  })) as string;
  const refs = await listServerRefs({
    http: await loadWebHttp(),
    corsProxy: GIT_PROXY,
    url,
    prefix: "refs/heads/",
    forPush: true,
    protocolVersion: 1,
  });
  return refs.length === 0;
};

/**
 * A branch that the remote does not have yet has to start from a commit that it has. For a branch that
 * it has, git asks this itself. A remote with no commit takes any first branch.
 */
const assertSharedHistory = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  if (await isRemoteEmpty(workspaceId, id)) return;

  // A repository that never had a remote has none of its commits, and a fetch would leave them here.
  if ((await listRemoteTrackingBranches(workspaceId, id)).length > 0) {
    // What is here about the remote can be old, or be about another one.
    await fetchRemote(workspaceId, id);
    const theirs = await readRemoteReachableOids(workspaceId, id);
    const { log } = await loadGit();
    const disk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };
    if ((await log({ ...disk, ref: branch })).some(({ oid }) => theirs.has(oid))) return;
  }
  throw new AppFailure("unrelated-history", { branch });
};

const NO_COMMIT = "0".repeat(40);

export const pushBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const { Errors, push } = await loadGit();
  const send = async (isNewBranchAllowed: boolean) =>
    await push({
      fs: getWorkspaceFilesystem(workspaceId),
      http: await loadWebHttp(),
      dir: toRepositoryRoot(id),
      corsProxy: GIT_PROXY,
      ref: branch,
      remoteRef: `refs/heads/${branch}`,
      onPrePush: ({ remoteRef }) => isNewBranchAllowed || remoteRef.oid !== NO_COMMIT,
    });

  await send(false)
    .catch(async (error: unknown) => {
      if (!(error instanceof Errors.UserCanceledError)) throw error;
      await assertSharedHistory(workspaceId, id, branch);
      await send(true);
    })
    .catch(async (error: unknown) => {
      throw await toRefusedPush(error);
    });
  await flushWorkspace(workspaceId);
};

/**
 * Delete a branch on the remote, by pushing nothing to it.
 *
 * Git's own spelling of the operation, and the reason this is three lines where
 * the provider port needed a method per provider: `git push origin :branch` is
 * the same request on GitHub and GitLab, where `DELETE /repos/…/git/refs/…` and
 * GitLab's equivalent are two different shapes with two different error bodies.
 */
export const deleteRemoteBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const { push } = await loadGit();

  await push({
    fs: getWorkspaceFilesystem(workspaceId),
    http: await loadWebHttp(),
    dir: toRepositoryRoot(id),
    corsProxy: GIT_PROXY,
    ref: branch,
    remoteRef: `refs/heads/${branch}`,
    delete: true,
  });
  await flushWorkspace(workspaceId);
};

const GIT_PROVIDER_KEY = "kzkt.gitProvider";

const readOriginConfig = async (workspaceId: string, id: RepositoryId) => {
  const { getConfig } = await loadGit();
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  const [url, gitProvider] = await Promise.all([
    getConfig({ ...repositoryOnDisk, path: "remote.origin.url" }).catch(() => undefined),
    getConfig({ ...repositoryOnDisk, path: GIT_PROVIDER_KEY }).catch(() => undefined),
  ]);
  return { url: url as unknown, gitProvider: gitProvider as unknown };
};

/**
 * Whether the folder has the clone of exactly this address. The provider name comes with the first
 * open of a design, so a clone with none is told by its address alone.
 */
export const isCloneOf = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
): Promise<boolean> => {
  const { url, gitProvider } = await readOriginConfig(workspaceId, id);
  const isSameProvider = gitProvider === undefined || gitProvider === origin.gitProvider;
  return url === toRemoteUrl(origin) && isSameProvider;
};

/** Throws where the folder has a repository with another address. */
export const assertNoOtherOrigin = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
): Promise<void> => {
  const { url } = await readOriginConfig(workspaceId, id);
  if (url === undefined || (await isCloneOf(workspaceId, id, origin))) return;
  throw new Error(`The folder ${id} has another repository than ${toRemoteUrl(origin)}`);
};

/**
 * Record where this working copy came from.
 *
 * **A clone writes `remote.origin.url` itself, and this writes it again on
 * purpose.** The value is identical, so the write is free; what it buys is that
 * one function establishes both facts, including for a repository that arrived
 * some other way. The provider name is the half git has no place for.
 *
 * Idempotent, and written on every open rather than only on creation: a clone that
 * no design was opened from has no provider name yet. It never gives a repository
 * another address than the one it has.
 */
export const writeOrigin = async (
  workspaceId: string,
  id: RepositoryId,
  origin: Repository,
): Promise<void> => {
  const { setConfig } = await import("isomorphic-git");
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };
  await assertNoOtherOrigin(workspaceId, id, origin);

  await setConfig({ ...repositoryOnDisk, path: "remote.origin.url", value: toRemoteUrl(origin) });
  await setConfig({ ...repositoryOnDisk, path: GIT_PROVIDER_KEY, value: origin.gitProvider });
  await flushWorkspace(workspaceId);
};

/** The repository has no remote after this, as before it was given one. */
export const removeOrigin = async (workspaceId: string, id: RepositoryId): Promise<void> => {
  const { setConfig } = await import("isomorphic-git");
  const repositoryOnDisk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };

  await setConfig({ ...repositoryOnDisk, path: "remote.origin.url", value: undefined });
  await setConfig({ ...repositoryOnDisk, path: GIT_PROVIDER_KEY, value: undefined });
  await flushWorkspace(workspaceId);
};

/**
 * Where this repository came from, or nothing for one with no remote.
 *
 * **`undefined` is a real state**, not a missing value: `git init` with no
 * remote is a repository with zero destinations, which is what `scratch` is.
 * A clone that no design was opened from also answers `undefined`, and gains its
 * provider name the first time that one is.
 */
export const readOrigin = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Repository | undefined> => {
  const { url, gitProvider } = await readOriginConfig(workspaceId, id);
  if (typeof url !== "string" || typeof gitProvider !== "string") return undefined;

  // The inverse of `toRemoteUrl`, and deliberately narrow: anything this did not
  // write is not something this can read back, and guessing at a shape it does
  // not recognise would put a wrong link on the workspace page.
  const parsed = /^https:\/\/([^/]+)\/(.+?)(?:\.git)?$/.exec(url);
  const host = parsed?.[1];
  const projectPath = parsed?.[2];
  if (host === undefined || projectPath === undefined) return undefined;

  return { gitProvider, host, projectPath };
};
