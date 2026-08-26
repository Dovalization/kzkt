import Link from "next/link";
import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { RepositoryList } from "@/components/git-provider/repository-list";
import { buttonVariants } from "@/components/ui/button";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { capabilityFrom, installUrlFor } from "@/git-provider/install";
import { newRepositoryUrl } from "@/git-provider/starter";
import { currentConnections } from "@/git-provider/storage/connections";
import { gitProviderFor } from "@/git-provider/storage/port-for";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";
import { cn } from "@/shared/utils/cn";

import type { RepositoryListing, RepositorySnapshot } from "@/git-provider/port";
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
      const listing: RepositoryListing = port
        ? await port.listRepositories()
        : { kind: "unauthorized" };
      const repositories: RepositorySnapshot[] =
        listing.kind === "listed" ? listing.repositories : [];

      return {
        connection,
        repositories,
        listing: listing.kind,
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

  /*
   * Offered for the hosted service only. A self-hosted Enterprise Server cannot
   * see a template that lives on github.com, so the link would open a form that
   * silently drops the template and hands back an empty repository — worse than
   * no link, because it looks like it worked.
   */
  const github = perConnection.find((entry) => entry.connection.gitProvider === "github");
  const starter =
    github && github.connection.host === DEFAULT_GIT_PROVIDER_HOST.github
      ? newRepositoryUrl(github.connection.host, true)
      : undefined;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium">Repositories</h1>
        <p className="text-base text-muted-foreground">
          Designs that live in a repository, read from it and committed back to it.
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
            listing={entry.listing}
            installUrl={entry.installUrl}
            isReadable={entry.isReadable}
            providerName={GIT_PROVIDER_NAME[entry.connection.gitProvider]}
          />
        </section>
      ))}

      {starter && (
        <div className="flex flex-col gap-2 border-t border-border pt-6">
          <h2 className="text-base">No designs repository yet?</h2>
          <p className="text-sm leading-snug text-muted-foreground">
            Create one from the KZKT starter — it arrives with a <code>kzkt check</code> workflow
            already wired, so the first pull request against it is gated. Then install KZKT on it to
            open it here.
          </p>
          <div>
            {/* A plain anchor: this leaves the app, and prefetching somebody's
                provider is not a thing to do quietly. */}
            <a href={starter} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Create a designs repository
            </a>
          </div>
        </div>
      )}

      <Link
        href={sceneHref.connections()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Connections
      </Link>
    </main>
  );
}
