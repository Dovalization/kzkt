import "client-only";

import {
  originUrl,
  type RepositoryId,
  type RepositoryOrigin,
  repositoryRoot,
} from "@/workspace/repository";
import { flushWorkspace, workspaceFilesystem } from "@/workspace/storage/filesystem";
import { git } from "@/workspace/storage/working-tree";

/**
 * Everything this repository does over the wire.
 *
 * **This is the module that makes the sha true.** The rest of this context
 * works on a repository that is already here; this is where one arrives from a
 * remote and where its commits go back, carrying the remote's own objects and
 * the remote's own names for them. ADR-030 has the measurement that
 * made it possible and Phase 39.5 the phase that spends it.
 *
 * **One module because it is one subject: the origin.** Who it is —
 * `recordOrigin` and `readOrigin`, the address git stores plus the one fact a
 * URL cannot carry — and how we talk to it. Clone, fetch and push are also the
 * only things in this context that need the HTTP client and the proxy route,
 * which is what lets every other module in `workspace/` be a pure local-disk
 * operation and what lets a test stub exactly one thing.
 *
 * **No credential is passed, and that is the design rather than an omission.**
 * `isomorphic-git` takes an `onAuth` callback and every example uses one; this
 * calls none, because the token lives in the session and the proxy adds it
 * server-side. A browser that never holds the credential cannot leak it, and
 * the alternative — handing a Git provider token to client code so a library
 * can put it in a header — is the shape this app has avoided since Phase 29.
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

/** The web `HttpClient`, lazily, for the same reason `git()` is lazy. */
const webHttp = async () => (await import("isomorphic-git/http/web")).default;

/**
 * Clone a repository into the workspace.
 *
 * **Not shallow, which is a measurement rather than a preference.** Depth 1 of
 * the test repository came back at 853 ms / 36 KB and the full clone at 750 ms /
 * 64 KB — the shallow one was SLOWER, because at this size round trips dominate
 * bytes. A designs repository costs about 0.44 KB per commit, so the full
 * history is affordable for two decades of use, and taking it removes the
 * question of what to do when somebody needs a commit the shallow clone cut
 * off. ADR-030 has the numbers.
 *
 * **Every branch, not just the checked-out one.** `singleBranch` would leave
 * the picker back where Phase 38.5 left it — asking the provider what branches
 * exist, on a cadence somebody has to choose. A clone's `refs/remotes/origin/*`
 * is that list, already here.
 */
export const cloneRepository = async (
  workspaceId: string,
  id: RepositoryId,
  origin: RepositoryOrigin,
  branch: string,
): Promise<void> => {
  const { clone } = await git();

  await clone({
    fs: workspaceFilesystem(workspaceId),
    http: await webHttp(),
    dir: repositoryRoot(id),
    url: originUrl(origin),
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
  const { fetch: fetchRefs } = await git();

  await fetchRefs({
    fs: workspaceFilesystem(workspaceId),
    http: await webHttp(),
    dir: repositoryRoot(id),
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

/**
 * Whether this working copy predates the clone, and so has to be replaced.
 *
 * **The marker is the fiction itself.** A copy built by the old `openWorkingCopy`
 * has `refs/kzkt/remote/<branch>` written at creation, always, because the
 * snapshot commit and the remote's sha were recorded as one act. A clone never
 * writes that namespace and a scratch repository never had a remote to record,
 * so the presence of any ref under it means exactly "this history was
 * synthesised here" — with no flag to keep in step and nothing to migrate off
 * later, since the refs go when the machinery does.
 *
 * The alternative was reading the root commit's author for `kzkt@localhost`,
 * which is equally true and walks the whole history to find out. This is a
 * directory listing.
 */
export const isPreMigration = async (workspaceId: string, id: RepositoryId): Promise<boolean> => {
  const { listRefs } = await git();

  const refs = await listRefs({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    filepath: FICTION_NAMESPACE,
  }).catch(() => []);

  return refs.length > 0;
};

/**
 * Send a branch's commits to the remote, as commits.
 *
 * **This is the whole of what Phase 33's replay did in 219 lines**, and the
 * difference is not length. That replayed each commit through the provider's
 * REST API against a budget of 500 writes an hour, and the remote minted its
 * own sha for every one — so a local oid and a remote sha were two names for
 * one commit and the app had to keep a table pairing them. A packfile is one
 * exchange, and the sha that lands is the sha computed here.
 *
 * `remoteRef` is stated rather than left to the ref's own name so a branch the
 * remote has never had is created by pushing to it, which is what makes a
 * local-only branch publishable without asking a provider to make it first.
 */
export const pushBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const { push } = await git();

  await push({
    fs: workspaceFilesystem(workspaceId),
    http: await webHttp(),
    dir: repositoryRoot(id),
    corsProxy: GIT_PROXY,
    ref: branch,
    remoteRef: `refs/heads/${branch}`,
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
  const { push } = await git();

  await push({
    fs: workspaceFilesystem(workspaceId),
    http: await webHttp(),
    dir: repositoryRoot(id),
    corsProxy: GIT_PROXY,
    ref: branch,
    remoteRef: `refs/heads/${branch}`,
    delete: true,
  });
  await flushWorkspace(workspaceId);
};

/**
 * Fetch, and move the branch up to the remote if it can move without a merge.
 *
 * **Refuses rather than merges, which is the same contract the old snapshot
 * `fastForward` had and now gets for free.** `isomorphic-git` throws
 * `FastForwardError` when the branch has commits the remote does not, so
 * "diverged" stops being a thing this app works out from a base ref and
 * becomes a thing git says. What to DO about it is a decision with three
 * answers and a dialog behind it — `conflict-dialog.tsx`, Phase 39.
 */
export const fastForwardBranch = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  const { fastForward } = await git();

  await fastForward({
    fs: workspaceFilesystem(workspaceId),
    http: await webHttp(),
    dir: repositoryRoot(id),
    corsProxy: GIT_PROXY,
    ref: branch,
    singleBranch: false,
  });
  await flushWorkspace(workspaceId);
};

/**
 * Where a repository lives, as git records it.
 *
 * **`remote.origin.url` and nothing beside it, plus the one fact a URL cannot
 * carry.** Git already stores a remote's address, so a second record of it is a
 * second thing to drift — which is the argument Phase 33 makes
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
 * **A clone writes `remote.origin.url` itself, and this writes it again on
 * purpose.** The value is identical, so the write is free; what it buys is that
 * one function establishes both facts, including for a repository that arrived
 * some other way. The provider name is the half git has no place for.
 *
 * Idempotent, and written on every open rather than only on creation: an
 * address is not a moving target, so a copy made before this was recorded gets
 * it the next time it is opened.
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
  await flushWorkspace(workspaceId);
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
  const parsed = /^https:\/\/([^/]+)\/(.+?)(?:\.git)?$/.exec(url);
  const host = parsed?.[1];
  const projectPath = parsed?.[2];
  if (host === undefined || projectPath === undefined) return undefined;

  return { gitProvider, host, projectPath };
};
