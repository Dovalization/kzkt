import "server-only";

import { buildInstallUrl, toCapability } from "@/git-provider/install";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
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
}

export async function readConnectionRepositories(
  connection: GitProviderConnection,
): Promise<ConnectionRepositories> {
  /*
   * No port means no ACTIVE credential, since Phase 43 gave every provider an
   * adapter — so the honest answer is the one a rejected credential gets. It
   * used to mean two things, and the second is what `isReadable` carried: a
   * provider this app could not speak to yet.
   */
  const port = createGitProviderPort(connection);
  const listing: RepositoryListing = port
    ? await port.listRepositories()
    : { kind: "unauthorized" };
  const repositories: RepositorySnapshot[] = listing.kind === "listed" ? listing.repositories : [];

  return {
    connection,
    repositories,
    listing: listing.kind,
    capability: port ? toCapability(repositories) : connection.capability,
    installUrl:
      connection.gitProvider === "github" ? buildInstallUrl(env, connection.host) : undefined,
  };
}
