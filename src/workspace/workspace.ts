import { type Repository, type RepositoryId } from "@/workspace/repository";

/**
 * The set of repositories somebody is working across.
 *
 * **A Map from the first commit, while there is one repository**, for the same
 * reason load propagates as a vector from the first commit: a workspace holding
 * SEVERAL repositories is the decision (`docs/MILESTONE-32.md`), and one-to-many
 * is the retrofit that touches every caller. A workspace is what VS Code means
 * by the word — a set of folders, each usually its own repository — because a
 * single `kzkt-designs` repository would put every design where nobody's pull requests
 * go through, which is the opposite of designs living next to their code.
 */
export interface Workspace {
  repositories: ReadonlyMap<RepositoryId, Repository>;
}

export const EMPTY_WORKSPACE: Workspace = { repositories: new Map() };

/** Add or replace, by id. */
export const withRepository = (workspace: Workspace, repository: Repository): Workspace => ({
  repositories: new Map(workspace.repositories).set(repository.id, repository),
});

/** Forget a repository. Says nothing about its files — that is the caller's. */
export const withoutRepository = (workspace: Workspace, id: RepositoryId): Workspace => {
  const repositories = new Map(workspace.repositories);
  repositories.delete(id);
  return { repositories };
};

/** In insertion order, which is the order they were added and so stable. */
export const repositoriesIn = (workspace: Workspace): Repository[] => [
  ...workspace.repositories.values(),
];
