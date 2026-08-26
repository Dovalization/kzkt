"use server";

import { currentConnections } from "@/git-provider/storage/connections";
import { gitProviderPort } from "@/git-provider/storage/provider-port";
import { auth } from "@/shared/infra/auth";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { Result } from "@/shared/utils/result";

/**
 * Where a local design can be published to.
 *
 * **Everything the installation already grants, and nothing more.** A GitHub App
 * is installed on repositories the user chose, with `contents: write`, on a
 * consent screen that said so — which `app/designs/repository-actions.ts` records as
 * being a stronger designation than anything this app could ask for again. So
 * the list of places a design may go IS the list of repositories KZKT can read,
 * and there is no second permission step.
 */

/** One place a design could go, in the parts a client needs to name it. */
export interface PublishTarget {
  gitProvider: string;
  host: string;
  projectPath: string;
  /** The branch a first publish lands on. */
  defaultBranch: string;
  isPrivate: boolean;
}

/**
 * Where a publish could go, or why nowhere.
 *
 * **Three answers, not a list, and the two extra ones cost a session to
 * relearn.** The first version dropped per-connection failures on the grounds
 * that a picker only needs things to pick from — so a REJECTED credential
 * rendered as "KZKT is not installed on any repository yet", which sends
 * somebody to re-grant access that was never the problem. That is the exact
 * conflation `docs/MILESTONE-32.md` records `listRepositories` being fixed for,
 * reintroduced one surface over and found the same way: by using it.
 *
 * `listed` with an empty array is still a real answer and still means what it
 * says: connected, nothing granted.
 */
export type PublishTargets =
  | { kind: "listed"; targets: PublishTarget[] }
  /** Every connection was refused. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized" }
  /** Nothing could answer — a rate limit, an outage, a provider with no adapter. */
  | { kind: "unavailable" };

/**
 * Every repository this account can write to, across every connection.
 *
 * One that answers wins: a rejected GitHub does not hide a working GitLab, and
 * the aggregate only reports a failure when there is nothing to report instead.
 */
export async function listPublishTargets(): Promise<Result<PublishTargets>> {
  const session = await auth();
  if (!session?.user?.id) return unauthorized();

  const connections = Object.values(await currentConnections());
  if (connections.length === 0) return fail("No Git provider is connected.", 400);

  const listings = await Promise.all(
    connections.map(async (connection) => {
      const port = gitProviderPort(connection);
      return port ? await port.listRepositories() : ({ kind: "unavailable" } as const);
    }),
  );

  const listed = listings.filter((listing) => listing.kind === "listed");
  if (listed.length === 0) {
    return succeed(
      listings.some((listing) => listing.kind === "unauthorized")
        ? { kind: "unauthorized" }
        : { kind: "unavailable" },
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
