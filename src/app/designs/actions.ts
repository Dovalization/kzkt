"use server";

import { readCurrentConnections } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth } from "@/shared/infra/auth";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { GitProvider } from "@/git-provider/identity";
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

/** A connection whose Git provider refused it, by where to reconnect it. */
export interface RefusedConnection {
  gitProvider: GitProvider;
  host: string;
}

export type PublishTargets =
  | { kind: "listed"; targets: PublishTarget[] }
  /** Every connection was refused. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized"; refused: RefusedConnection[] }
  /** Nothing could answer — a rate limit, an outage, a provider with no adapter. */
  | { kind: "unavailable" };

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
  if (connections.length === 0) return fail("No Git provider is connected.", 400);

  const listings = await Promise.all(
    connections.map(async (connection) => {
      const port = createGitProviderPort(connection);
      return port ? await port.listRepositories() : ({ kind: "unavailable" } as const);
    }),
  );

  const listed = listings.filter((listing) => listing.kind === "listed");
  if (listed.length === 0) {
    const refused = connections
      .filter((_connection, index) => listings[index]?.kind === "unauthorized")
      .map(({ gitProvider, host }) => ({ gitProvider, host }));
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
  });
}
