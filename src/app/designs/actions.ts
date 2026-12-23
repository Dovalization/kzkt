"use server";

import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import {
  canChooseRepositories,
  fetchConnectionStanding,
} from "@/git-provider/storage/read-connection-standing";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";
import { succeed, unauthorized } from "@/shared/utils/result";

import type { GitProvider, GitProviderConnection } from "@/git-provider/identity";
import type { Result } from "@/shared/utils/result";

/** One place a design could go, in the parts a client needs to name it. */
export interface PublishTarget {
  gitProvider: GitProvider;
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

  const standings = await Promise.all(
    connections.map(async (connection) => ({
      place: toPlace(connection),
      standing: await fetchConnectionStanding(connection),
    })),
  );

  const repositories = standings.flatMap(({ standing }) =>
    standing.kind === "ready" ? standing.repositories : [],
  );
  const usable = standings.filter(
    ({ standing }) => standing.kind === "ready" || standing.kind === "nothing-chosen",
  );
  if (usable.length === 0) {
    const refused = standings
      .filter(({ standing }) => standing.kind === "refused")
      .map(({ place }) => place);
    return succeed(
      refused.length > 0 ? { kind: "unauthorized", refused } : { kind: "unavailable" },
    );
  }

  return succeed({
    kind: "listed",
    targets: repositories.map(({ repository, defaultBranch, isPrivate }) => ({
      gitProvider: repository.gitProvider,
      host: repository.host,
      projectPath: repository.projectPath,
      defaultBranch,
      isPrivate,
    })),
    choosable: usable.map(({ place }) => place).filter(canChooseRepositories),
  });
}
