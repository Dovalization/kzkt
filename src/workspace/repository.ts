/**
 * A repository in the workspace, as a value.
 *
 * **The same word as `git-provider`'s `Repository`, and a different model.**
 * That is what bounded contexts are for rather than a collision to design
 * around: git-provider's is a remote ADDRESS — `{ gitProvider, host,
 * projectPath }`, enough to ask a provider for something — and this is a
 * repository that exists, on a disk, with objects and refs. A file needing both
 * aliases one of them, which is the honest price of two contexts meeting.
 * The context map, strategic-ddd.
 *
 * Deliberately thin, because everything durable about a repository is IN the
 * repository. This holds only what git does not: a stable id to key the
 * workspace on, and the name a person reads.
 */

/** Stable, and used as a directory name on the workspace filesystem. */
export type RepositoryId = string;

export interface Repository {
  id: RepositoryId;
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
export const repositoryRoot = (id: RepositoryId): string => `/${id}`;

/** A path inside a repository, from a path relative to its root. */
export const pathIn = (id: RepositoryId, path: string): string =>
  `${repositoryRoot(id)}/${path.replace(/^\/+/, "")}`;

/**
 * Where a repository lives, in the three parts the app addresses it by.
 *
 * Here rather than beside the code that writes it, because it is what a
 * repository IS rather than how it is stored — and the workspace surface needs
 * it to link a design back to its canvas without re-deriving it from a URL.
 *
 * `gitProvider` is the part a URL cannot carry: `https://git.example.com/t/a.git`
 * could be either provider, and only the connection that opened it knows.
 */
export interface RepositoryOrigin {
  gitProvider: string;
  host: string;
  projectPath: string;
}

/** The address as git spells one, so `git remote -v` in a clone reads normally. */
export const originUrl = (origin: RepositoryOrigin): string =>
  `https://${origin.host}/${origin.projectPath}.git`;

/**
 * The directory a repository's working copy lives in, from where it came from.
 *
 * A slug rather than the address itself, because this is a path segment and an
 * address has slashes and dots in it. It is one-way on purpose: nothing reads
 * an address back OUT of an id — `readOrigin` answers that from git config,
 * where the address is stored unmangled.
 *
 * Stable across reloads, which is what makes a working copy findable again.
 */
export const toRepositoryId = (origin: RepositoryOrigin): RepositoryId =>
  `${origin.gitProvider}-${origin.host}-${origin.projectPath}`.replace(/[^a-z0-9-]+/gi, "-");
