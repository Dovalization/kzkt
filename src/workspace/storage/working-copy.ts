import {
  originUrl,
  type RepositoryId,
  type RepositoryOrigin,
  repositoryRoot,
} from "@/workspace/repository";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { commits } from "@/workspace/storage/history";
import { cloneRepository } from "@/workspace/storage/remote";

/**
 * The local repository a remote-backed design is edited in.
 *
 * **"Working copy" is the invariant's own word for this**, not a coinage:
 * invariant 12's amendment turns on it — "a working copy and its remote are ONE
 * home, not two" — and the whole reason a browser repository does not break the
 * one-home rule is that a clone and its origin are one repository in two places.
 *
 * **It is a clone now, and that sentence used to say the opposite.** Through
 * Phase 32 this module read: _"This is a snapshot, not a clone, and the
 * difference is the point"_ — the files the remote had, under one synthetic
 * commit that said so, because fetching real history needed a smart-HTTP path
 * that `docs/BROWSER-GIT.md` had concluded was unreachable. Phase 39.5 reached
 * it, so the snapshot, its author, its message and the whole `localOid → sha`
 * correspondence beneath it are gone rather than improved. What is here is a
 * clone, and the sha is the remote's own. `docs/MILESTONE-39.5.md`
 */

export interface OpenedWorkingCopy {
  /** Whether this call created the repository, or found one already there. */
  created: boolean;
}

/**
 * Open the working copy, cloning it the first time.
 *
 * Named for what a caller wants rather than for what happens on the first call:
 * opening is what every caller is doing, and whether that also had to fetch the
 * repository is the return value rather than the point.
 *
 * **Idempotent, and that is what protects uncommitted work.** Opening a design
 * a second time must not overwrite a working tree somebody has edited since, so
 * a repository that already has a commit is left exactly as it is — which is
 * also what makes cloning safe to attempt here at all, since `clone` into a
 * directory that already holds a repository is an error rather than a no-op.
 *
 * **No `RemoteState` argument, and its absence is most of the phase.** This
 * used to take the sha and bytes the SERVER had read while rendering the page,
 * because they were the only way to have any content at all. A clone brings its
 * own, so the page's reading is no longer a seed — leaving the caller free to
 * treat it as what it actually is, an observation of where the branch was.
 */
export const openWorkingCopy = async (
  workspaceId: string,
  id: RepositoryId,
  origin: RepositoryOrigin,
  branch: string,
): Promise<OpenedWorkingCopy> => {
  if ((await commits(workspaceId, id, 1)).length > 0) return { created: false };

  await cloneRepository(workspaceId, id, origin, branch);
  return { created: true };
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
