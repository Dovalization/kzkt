/**
 * A repository as a value.
 *
 * Pure, and deliberately thin: everything durable about a repository is IN the
 * repository, which is the point of Phase 32. This holds what git does not — a
 * stable id to key the workspace on, and the name a person reads.
 */

/** Stable, and used as a directory name on the workspace filesystem. */
export type RepoId = string;

export interface Repo {
  id: RepoId;
  /** What a person calls it. Free text; not a path. */
  name: string;
  /**
   * Where it pushes, when it has one.
   *
   * **Absent is a real state, not a missing value** — `git init` with no remote
   * is a repository with zero destinations, which `ROADMAP.md` records as the
   * case that makes a first run good. It is also the case where a browser
   * evicting storage loses work outright.
   */
  remote?: string;
}

/**
 * Where a repository's working tree sits.
 *
 * One directory per repository on one filesystem per workspace, rather than one
 * filesystem per repository: `isomorphic-git` takes `dir` on every call, so the
 * split costs nothing here and saves opening N IndexedDB databases to show a
 * list of N repositories.
 */
export const repoRoot = (id: RepoId): string => `/${id}`;

/** A path inside a repository, from a path relative to its root. */
export const pathIn = (id: RepoId, path: string): string =>
  `${repoRoot(id)}/${path.replace(/^\/+/, "")}`;
