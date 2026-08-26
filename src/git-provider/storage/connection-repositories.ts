import "server-only";

import { installUrl, toCapability } from "@/git-provider/install";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { env } from "@/shared/infra/env";

import type { GitProviderCapability, GitProviderConnection } from "@/git-provider/identity";
import type { RepositoryListing, RepositorySnapshot } from "@/git-provider/port";

/**
 * What one connection can reach, resolved once.
 *
 * **Extracted at Phase 38 because two pages need it and neither is the other's
 * subset.** `/designs` names the hosts without asking any of them anything —
 * connections come off the JWT, so that page costs no network at all — and
 * `/designs/<host>` asks exactly one. The cross-host page that used to ask all
 * of them at once is gone with the `repositories/` segment.
 */
export interface ConnectionRepositories {
  connection: GitProviderConnection;
  repositories: RepositorySnapshot[];
  listing: RepositoryListing["kind"];
  /**
   * Derived, never believed: a connection can read repositories exactly when it
   * can see one. `install.ts` has why the query string GitHub redirects with is
   * not the answer.
   */
  capability: GitProviderCapability;
  /**
   * Absent for GitLab, whose OAuth grant is account-wide and needs no second
   * consent, and on a deployment that registered an OAuth App.
   */
  installUrl: string | undefined;
  /**
   * A connection this app cannot yet read, which is not a broken one. Phase 43
   * is GitLab's adapter.
   */
  isReadable: boolean;
}

export async function readConnectionRepositories(
  connection: GitProviderConnection,
): Promise<ConnectionRepositories> {
  const port = gitProviderPort(connection);
  const listing: RepositoryListing = port
    ? await port.listRepositories()
    : { kind: "unauthorized" };
  const repositories: RepositorySnapshot[] = listing.kind === "listed" ? listing.repositories : [];

  return {
    connection,
    repositories,
    listing: listing.kind,
    capability: port ? toCapability(repositories) : connection.capability,
    installUrl: connection.gitProvider === "github" ? installUrl(env, connection.host) : undefined,
    isReadable: port !== undefined,
  };
}
