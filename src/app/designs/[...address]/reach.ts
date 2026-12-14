import "server-only";

import { findConnectionByHost } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";

import type { UnreachableReason } from "@/components/git-provider/unreachable";
import type { GitProviderPort } from "@/git-provider/port";
import type { Repository } from "@/git-provider/repository";

/** The connection a host names, the port it opens, and nothing more. */
export interface Reached {
  port: GitProviderPort;
  repository: Repository;
  branch: string;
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
 * It also removes a `?? "HEAD"` fallback that could not work: `git/trees`
 * accepts a ref, but `git/ref/heads/HEAD` is a 404 because there is no branch
 * called HEAD. The fallback would have produced a read-only canvas with no
 * stated reason.
 *
 * Answers with a reason when the answer is worth showing rather than 404ing:
 * the credential is expired or revoked, or the Git provider refused or did not
 * answer. `undefined` is "not there" and still answers 404 — a host nobody
 * connected, or a repository the listing does not contain.
 */
export const findReachedRepository = async (
  host: string,
  projectPath: string,
): Promise<Reached | UnreachableReason | undefined> => {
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

  const { kind } = connection.credential;
  if (kind === "expired" || kind === "revoked") return "unauthorized";

  const port = createGitProviderPort(connection);
  if (!port) return undefined;

  const listing = await port.listRepositories();
  // Not folded into the `find` below: an active credential that the Git
  // provider refuses with a 401 and a listing that simply does not contain this
  // repository are different answers, and giving both to `notFound` put a bare
  // 404 in front of a refused token.
  if (listing.kind !== "listed") return listing.kind;

  const summary = listing.repositories.find((each) => each.repository.projectPath === projectPath);
  if (!summary) return undefined;

  return {
    port,
    repository: { gitProvider: connection.gitProvider, host: connection.host, projectPath },
    branch: summary.defaultBranch,
  };
};

/** `findReachedRepository` answered with a reason rather than a repository. */
export const isUnreachable = (
  reached: Reached | UnreachableReason | undefined,
): reached is UnreachableReason => typeof reached === "string";
