import Link from "next/link";
import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { RepositoryList } from "@/components/git-provider/repository-list";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { capabilityFrom, installUrlFor } from "@/git-provider/install";
import { currentConnections } from "@/git-provider/storage/connections";
import { gitProviderFor } from "@/git-provider/storage/port-for";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";

import type { RepositorySummary } from "@/git-provider/port";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Repositories",
};

/**
 * What KZKT can read, across every connection.
 *
 * **A browser rather than a second kind of row in the design list.** A merged
 * list needs an index cache to be affordable, the cache needs webhooks to know
 * when to drop an entry, and webhooks are two phases away — so building it here
 * means building it blind. `docs/MILESTONE-30.md` has the argument.
 *
 * The consequence is honest: repository-backed designs live behind two clicks
 * and say plainly where they are, rather than sitting beside Postgres-backed
 * ones and looking like something they are not.
 */
export default async function RepositoriesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  // The redacted summary cannot answer this — the port needs the credential,
  // and the credential is on the JWT and only there. `connections.ts`.
  const connections = Object.values(await currentConnections());

  const perConnection = await Promise.all(
    connections.map(async (connection) => {
      const port = gitProviderFor(connection);
      const repositories: RepositorySummary[] = port ? await port.listRepositories() : [];

      return {
        connection,
        repositories,
        // Derived, never believed: a connection can read repositories exactly
        // when it can see one. `install.ts` has why the query string GitHub
        // redirects with is not the answer.
        capability: port ? capabilityFrom(repositories) : connection.capability,
        // Absent for GitLab, whose OAuth grant is account-wide and needs no
        // second consent, and on a deployment that registered an OAuth App.
        installUrl:
          connection.gitProvider === "github" ? installUrlFor(env, connection.host) : undefined,
        // A connection this app cannot yet read, which is not a broken one.
        // Phase 43 is GitLab's adapter.
        isReadable: port !== undefined,
      };
    }),
  );

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium">Repositories</h1>
        <p className="text-base text-muted-foreground">
          Designs that live in a repository, read straight from it. Nothing here is editable yet.
        </p>
      </div>

      {connections.length === 0 && (
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">
          Nothing connected.{" "}
          <Link href={sceneHref.connections()} className="underline underline-offset-4">
            Connect a Git provider
          </Link>{" "}
          to read designs out of a repository.
        </p>
      )}

      {perConnection.map((entry) => (
        <section
          key={`${entry.connection.gitProvider}:${entry.connection.host}`}
          className="flex flex-col gap-2"
        >
          <h2 className="text-base">
            {GIT_PROVIDER_NAME[entry.connection.gitProvider]}{" "}
            <span className="font-mono text-sm text-muted-foreground">{entry.connection.host}</span>
          </h2>

          <RepositoryList
            repositories={entry.repositories}
            capability={entry.capability}
            installUrl={entry.installUrl}
            isReadable={entry.isReadable}
            providerName={GIT_PROVIDER_NAME[entry.connection.gitProvider]}
          />
        </section>
      ))}

      <Link
        href={sceneHref.connections()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Connections
      </Link>
    </main>
  );
}
