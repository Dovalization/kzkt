import "server-only";

import { findConnectionByHost } from "@/git-provider/storage/connections";
import { fetchConnectionStanding } from "@/git-provider/storage/read-connection-standing";

import type { UnreachableReason } from "@/components/git-provider/unreachable";
import type { GitProvider } from "@/git-provider/identity";
import type { Repository } from "@/git-provider/repository";

/** A repository that the person's connection lists, and its default branch. */
export interface Reached {
  repository: Repository;
  branch: string;
}

/** Why a repository could not be read, and the provider of the connection that said so. */
export interface Unreached {
  reason: UnreachableReason;
  gitProvider: GitProvider;
}

/**
 * A repository this session can actually act on, at its default branch.
 *
 * **The installation's own list is the gate, not just the source of a branch
 * name.** A repository absent from it is one this credential cannot act on — a
 * hand-typed path, or one the App was never installed on — and attempting the
 * read anyway would send a request we know will be refused. Answering
 * `notFound` is what the rest of this codebase does for anything owned by
 * somebody else.
 *
 * The default branch comes from that list because `git/ref/heads/HEAD` is a
 * 404: there is no branch called HEAD.
 *
 * Answers with a reason when the answer is worth showing rather than 404ing:
 * the credential is expired or revoked, or the Git provider refused or did not
 * answer. `undefined` is "not there" and still answers 404 — a host nobody
 * connected, or a repository the listing does not contain.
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
   * host naming a server they have not connected resolves to nothing and 404s.
   * The provider comes back off the connection rather than out of the path — a
   * host serves one provider, so this is a lookup rather than a choice.
   */
  const connection = await findConnectionByHost(host);
  if (!connection) return undefined;

  const { gitProvider } = connection;
  const standing = await fetchConnectionStanding(connection);
  // Apart from a repository that is not in the list: a refused token and a repository that is not
  // there are two answers, and `notFound` for both put a bare 404 in front of a refused token.
  if (standing.kind === "refused" || standing.kind === "no-answer") {
    return { reason: standing.kind, gitProvider };
  }
  if (standing.kind !== "ready") return undefined;

  const summary = standing.repositories.find((each) => each.repository.projectPath === projectPath);
  if (!summary) return undefined;

  return {
    repository: { gitProvider, host: connection.host, projectPath },
    branch: summary.defaultBranch,
  };
};

/** `findReachedRepository` answered with a reason rather than a repository. */
export const isUnreachable = (reached: Reached | Unreached | undefined): reached is Unreached =>
  reached !== undefined && "reason" in reached;
