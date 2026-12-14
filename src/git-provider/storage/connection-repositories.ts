import "server-only";

import { buildInstallUrl, toCapability } from "@/git-provider/install";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { env } from "@/shared/infra/env";

import type { GitProviderCapability, GitProviderConnection } from "@/git-provider/identity";
import type { ProviderRepository, RepositoryListing } from "@/git-provider/port";

export interface ConnectionRepositories {
  connection: GitProviderConnection;
  repositories: ProviderRepository[];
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

export async function fetchConnectionRepositories(
  connection: GitProviderConnection,
): Promise<ConnectionRepositories> {
  const port = createGitProviderPort(connection);
  const listing: RepositoryListing = port
    ? await port.listRepositories()
    : { kind: "unauthorized" };
  const repositories: ProviderRepository[] = listing.kind === "listed" ? listing.repositories : [];

  return {
    connection,
    repositories,
    listing: listing.kind,
    capability: toCapability(listing, connection.capability),
    installUrl:
      connection.gitProvider === "github" ? buildInstallUrl(env, connection.host) : undefined,
  };
}
