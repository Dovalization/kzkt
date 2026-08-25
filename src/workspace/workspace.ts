import { type Repo, type RepoId } from "@/workspace/repo";

/**
 * The set of repositories somebody is working across.
 *
 * **A Map from the first commit, while there is one repository**, for the same
 * reason load propagates as a vector from the first commit: a workspace holding
 * SEVERAL repositories is the decision (`docs/MILESTONE-32.md`), and one-to-many
 * is the retrofit that touches every caller. A workspace is what VS Code means
 * by the word — a set of folders, each usually its own repository — because a
 * single `kzkt-designs` repo would put every design where nobody's pull requests
 * go through, which is the opposite of designs living next to their code.
 */
export interface Workspace {
  repos: ReadonlyMap<RepoId, Repo>;
}

export const EMPTY_WORKSPACE: Workspace = { repos: new Map() };

/** Add or replace, by id. */
export const withRepo = (workspace: Workspace, repo: Repo): Workspace => ({
  repos: new Map(workspace.repos).set(repo.id, repo),
});

/** Forget a repository. Says nothing about its files — that is the caller's. */
export const withoutRepo = (workspace: Workspace, id: RepoId): Workspace => {
  const repos = new Map(workspace.repos);
  repos.delete(id);
  return { repos };
};

/** In insertion order, which is the order they were added and so stable. */
export const reposIn = (workspace: Workspace): Repo[] => [...workspace.repos.values()];
