import "server-only";

import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { findConnectionByHost } from "@/git-provider/storage/connections";
import {
  canChooseRepositories,
  fetchConnectionStanding,
} from "@/git-provider/storage/read-connection-standing";
import { env } from "@/shared/infra/env";

import type { UnreachableReason } from "@/components/git-provider/unreachable";
import type { GitProvider } from "@/git-provider/identity";
import type { Repository } from "@/git-provider/repository";

/** A repository that the person's connection lists, and its default branch. */
export interface Reached {
  repository: Repository;
  branch: string;
}

/** Why a repository could not be read, and the Git provider that it is on. */
export type Unreached = { gitProvider: GitProvider } & (
  | { reason: UnreachableReason }
  /** This deployment serves the host, and the person has no connection to it. */
  | { reason: "not-connected" }
  /** The connection works, and its list does not hold the repository. */
  | { reason: "not-listed"; canChooseRepositories: boolean }
);

/**
 * A repository this session can actually act on, at its default branch.
 *
 * **The installation's own list is the gate, not just the source of a branch
 * name.** A repository absent from it is one this credential cannot act on — a
 * hand-typed path, or one the App was never installed on — and attempting the
 * read anyway would send a request we know will be refused. The two get the same
 * answer, so the page never says whether somebody else's repository exists.
 *
 * The default branch comes from that list because `git/ref/heads/HEAD` is a
 * 404: there is no branch called HEAD.
 *
 * Answers with a reason where the person can do something about it. `undefined`
 * answers 404: a host that this deployment does not serve.
 */
export const findReachedRepository = async (
  host: string,
  projectPath: string,
): Promise<Reached | Unreached | undefined> => {
  /*
   * Scoped by the session's own connections, which is what makes a URL safe to
   * take a host from.
   *
   * A repository is reachable only through a credential this user holds, so a
   * host naming a server they have not connected reaches nothing, whatever the
   * path says.
   * The provider comes back off the connection rather than out of the path — a
   * host serves one provider, so this is a lookup rather than a choice.
   */
  const connection = await findConnectionByHost(host);
  if (!connection) {
    const servedGitProvider = findConnectableGitProviders(env).find(
      (candidate) => findClientHost(env, candidate) === host,
    );
    return servedGitProvider && { reason: "not-connected", gitProvider: servedGitProvider };
  }

  const { gitProvider } = connection;
  const standing = await fetchConnectionStanding(connection);
  if (standing.kind === "refused" || standing.kind === "no-answer") {
    return { reason: standing.kind, gitProvider };
  }
  if (standing.kind === "not-served") return undefined;

  const repositories = standing.kind === "ready" ? standing.repositories : [];
  const summary = repositories.find((each) => each.repository.projectPath === projectPath);
  if (!summary) {
    return {
      reason: "not-listed",
      gitProvider,
      canChooseRepositories: canChooseRepositories(connection),
    };
  }

  return {
    repository: { gitProvider, host: connection.host, projectPath },
    branch: summary.defaultBranch,
  };
};

/** `findReachedRepository` answered with a reason rather than a repository. */
export const isUnreachable = (reached: Reached | Unreached | undefined): reached is Unreached =>
  reached !== undefined && "reason" in reached;
