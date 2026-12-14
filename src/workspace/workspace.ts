import { type LocalRepository, type Repository, type RepositoryId } from "@/workspace/repository";

/**
 * The set of repositories somebody is working across.
 *
 * **A Map from the first commit, while there is one repository**, for the same
 * reason load propagates as a vector from the first commit: a workspace holding
 * SEVERAL repositories is the decision (Phase 32), and one-to-many
 * is the retrofit that touches every caller. A workspace is what VS Code means
 * by the word — a set of folders, each usually its own repository — because a
 * single `kzkt-designs` repository would put every design where nobody's pull requests
 * go through, which is the opposite of designs living next to their code.
 */
export interface Workspace {
  repositories: ReadonlyMap<RepositoryId, LocalRepository>;
}

export const EMPTY_WORKSPACE: Workspace = { repositories: new Map() };

/** Add or replace, by id. */
export const withRepository = (workspace: Workspace, repository: LocalRepository): Workspace => ({
  repositories: new Map(workspace.repositories).set(repository.id, repository),
});

/** Forget a repository. Says nothing about its files — that is the caller's. */
export const withoutRepository = (workspace: Workspace, id: RepositoryId): Workspace => {
  const repositories = new Map(workspace.repositories);
  repositories.delete(id);
  return { repositories };
};

/** In insertion order, which is the order they were added and so stable. */
export const listRepositories = (workspace: Workspace): LocalRepository[] => [
  ...workspace.repositories.values(),
];

/**
 * A repository as the workspace surface shows it: the value, plus what is in it
 * and how it stands.
 *
 * **Separate from `LocalRepository` on purpose.** That one is deliberately thin
 * because everything durable about a repository is IN the repository; this is a
 * READING of one, taken at a moment, and putting a file count on the value
 * would make it a thing that goes stale. `repository.ts` has the argument.
 *
 * Two raw counts rather than a `LocalRepositoryState`, and for the reason the
 * status bar carries two marks: whether the tree is dirty and whether the
 * commits have travelled are separate questions, and a single state word has to
 * pick one to show. A row that says `main*` and `↑2` says both.
 */
export interface WorkspaceRepository {
  repository: LocalRepository;
  /**
   * Where it came from, parsed once by the thing that read it.
   *
   * `Repository.remote` is the URL git stores; this is the same fact in the
   * three parts a route is built from. Re-deriving them from the URL at the
   * call site would need the provider guessed, and only the connection that
   * opened the repository ever knew it.
   */
  origin?: Repository | undefined;
  /** Design names — paths without the extension, which §3 makes the identity. */
  designs: string[];
  /** The branch HEAD is on, or `undefined` for a repository with no commits. */
  branch: string | undefined;
  /** Files the working tree has that the last commit does not. */
  changedFileCount: number;
  /** Commits the remote has not seen. */
  commitsAhead: number;
  /**
   * False when this browser cannot read the repository: its files are sealed with another key. Its
   * design names are still known, because ADR-047 leaves names and sizes unencrypted. Every other
   * field is then empty.
   */
  isReadable: boolean;
}

/** The workspace of "Shared in this browser", which anybody with this browser profile opens. ADR-047 */
export const SHARED_WORKSPACE_ID = "~shared";

/**
 * The workspace of an account's "My local designs". An account id keeps its own value, so each
 * store made before ADR-047 keeps its name. An id that starts with `~` gets one more `~`, so no
 * account id becomes the shared workspace.
 */
export const toAccountWorkspaceId = (accountId: string): string =>
  accountId.startsWith("~") ? `~${accountId}` : accountId;
