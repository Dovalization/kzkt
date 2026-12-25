/**
 * A repository in the workspace, as a value.
 *
 * **`Local`, because `Repository` is a remote ADDRESS**, below and in
 * `git-provider` — `{ gitProvider, host, projectPath }`, enough to ask a
 * provider for something — and this is a repository that exists, on a disk,
 * with objects and refs. The context map, strategic-ddd.
 *
 * Deliberately thin, because everything durable about a repository is IN the
 * repository. This holds only what git does not: a stable id to key the
 * workspace on, and the name a person reads.
 */

/** Stable, and used as a directory name on the workspace filesystem. */
export type RepositoryId = string;

export interface LocalRepository {
  id: RepositoryId;
  /** What a person calls it. Free text; not a path. */
  name: string;
}

/**
 * Where a repository's working tree sits.
 *
 * One directory per repository on one filesystem per workspace, rather than one
 * filesystem per repository: `isomorphic-git` takes `dir` on every call, so the
 * split costs nothing here and saves opening N IndexedDB databases to show a
 * list of N repositories.
 */
export const toRepositoryRoot = (id: RepositoryId): string => `/${id}`;

/** A path inside a repository, from a path relative to its root. */
export const toWorkspacePath = (id: RepositoryId, path: string): string => {
  const relative = path.replace(/^\/+/, "");
  const parts = relative.split("/");
  const isLeavingRepository = parts.some(
    (part) => part === "." || part === ".." || part.includes("\\"),
  );
  if (isLeavingRepository) throw new Error(`A path in a repository stays in it: ${path}`);
  return `${toRepositoryRoot(id)}/${relative}`;
};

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
export interface Repository {
  gitProvider: string;
  host: string;
  projectPath: string;
}

/** The address as git spells one, so `git remote -v` in a clone reads normally. */
export const toRemoteUrl = (origin: Repository): string =>
  `https://${origin.host}/${origin.projectPath}.git`;

/** Each character that a folder name does not take is its code, so no two texts give one name. */
const toFolderPart = (text: string): string =>
  text.replace(/[^a-z0-9-]/gi, (character) => `_${character.charCodeAt(0).toString(16)}_`);

/**
 * The folder of a new clone, from its address. One address has one folder, and one folder has one
 * address. Nothing reads an address back out of it: `readOrigin` answers that from git config.
 *
 * A clone that is here already can be in an older folder, so ask `findCloneId` for the one to open.
 */
export const toRepositoryId = ({ gitProvider, host, projectPath }: Repository): RepositoryId =>
  [gitProvider, host, projectPath].map(toFolderPart).join(".");

/** The folder that a clone had before. More than one address has the same one. */
export const toOldRepositoryId = ({ gitProvider, host, projectPath }: Repository): RepositoryId =>
  `${gitProvider}-${host}-${projectPath}`.replace(/[^a-z0-9-]+/gi, "-");

/** The id of a repository that starts in this browser, with no remote. An address makes the others. */
export const buildLocalRepositoryId = (uniqueId: string): RepositoryId => `local-${uniqueId}`;

export const isLocalRepositoryId = (id: RepositoryId): boolean => id.startsWith("local-");
