"use server";

import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { buildInstallUrl } from "@/git-provider/install";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";
import { succeed, unauthorized } from "@/shared/utils/result";

import type { GitProvider, GitProviderConnection } from "@/git-provider/identity";
import type { RepositoryListing } from "@/git-provider/port";
import type { Result } from "@/shared/utils/result";

/** One place a design could go, in the parts a client needs to name it. */
export interface PublishTarget {
  gitProvider: string;
  host: string;
  projectPath: string;
  /** The branch a first publish lands on. */
  defaultBranch: string;
  isPrivate: boolean;
}

/** A connection, in the parts a link to repair it needs. */
export interface ConnectionPlace {
  gitProvider: GitProvider;
  host: string;
}

export type PublishTargets =
  /** `choosable` are the connections with a page where a person chooses repositories. */
  | { kind: "listed"; targets: PublishTarget[]; choosable: ConnectionPlace[] }
  /** No Git provider is connected. `connectable` are the places that this deployment offers. */
  | { kind: "unconnected"; connectable: ConnectionPlace[] }
  /** Every connection was refused. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized"; refused: ConnectionPlace[] }
  /** Nothing could answer — a rate limit, an outage, a provider with no adapter. */
  | { kind: "unavailable" };

type Listing = { connection: GitProviderConnection } & (
  Extract<RepositoryListing, { kind: "listed" }> | { kind: "unauthorized" | "unavailable" }
);

const listRepositoriesOf = async (connection: GitProviderConnection): Promise<Listing> => {
  const port = createGitProviderPort(connection);
  if (port) return { connection, ...(await port.listRepositories()) };

  const isCredentialDead =
    connection.credential.kind === "expired" || connection.credential.kind === "revoked";
  return { connection, kind: isCredentialDead ? "unauthorized" : "unavailable" };
};

const toPlace = ({ gitProvider, host }: GitProviderConnection): ConnectionPlace => ({
  gitProvider,
  host,
});

/**
 * Every repository this account can write to, across every connection.
 *
 * One that answers wins: a rejected GitHub does not hide a working GitLab, and
 * the aggregate only reports a failure when there is nothing to report instead.
 */
export async function fetchPublishTargets(): Promise<Result<PublishTargets>> {
  const session = await auth();
  if (!session?.user?.id) return unauthorized();

  const connections = Object.values(await readCurrentConnections());
  if (connections.length === 0) {
    const connectable = findConnectableGitProviders(env).map((gitProvider) => ({
      gitProvider,
      host: findClientHost(env, gitProvider),
    }));
    return succeed({ kind: "unconnected", connectable });
  }

  const listings = await Promise.all(connections.map(listRepositoriesOf));

  const listed = listings.filter((listing) => listing.kind === "listed");
  if (listed.length === 0) {
    const refused = listings
      .filter((listing) => listing.kind === "unauthorized")
      .map((listing) => toPlace(listing.connection));
    return succeed(
      refused.length > 0 ? { kind: "unauthorized", refused } : { kind: "unavailable" },
    );
  }

  return succeed({
    kind: "listed",
    targets: listed.flatMap((listing) =>
      listing.repositories.map((each) => ({
        gitProvider: each.repository.gitProvider,
        host: each.repository.host,
        projectPath: each.repository.projectPath,
        defaultBranch: each.defaultBranch,
        isPrivate: each.isPrivate,
      })),
    ),
    choosable: listed
      .map(({ connection }) => toPlace(connection))
      .filter(
        ({ gitProvider, host }) =>
          gitProvider === "github" && buildInstallUrl(env, host) !== undefined,
      ),
  });
}
