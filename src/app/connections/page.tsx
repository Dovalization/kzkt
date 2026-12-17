import { Suspense } from "react";
import { redirect } from "next/navigation";

import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { ConnectionList } from "@/components/auth/connection-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { Input } from "@/components/ui/input";
import { PageHeading, PageShell } from "@/components/ui/page-shell";
import { ConnectionListSkeleton } from "@/components/ui/skeletons";
import { findConnectableGitProviders, GIT_PROVIDER_NAME } from "@/git-provider/config";
import { buildConnectionKey, DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { buildInstallUrl, toCapability } from "@/git-provider/install";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import { createGitProviderPort } from "@/git-provider/storage/git-provider-port";
import { auth } from "@/shared/infra/auth";
import { env } from "@/shared/infra/env";
import { cn } from "@/shared/utils/cn";

import type { ConnectFailure } from "@/app/connect/redirects";
import type { GitProvider, PublicConnection } from "@/git-provider/identity";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Connections",
};

/**
 * `?error=` is minted by the connect routes and is also whatever anybody types.
 * Parsed rather than read, and an unrecognised reason renders nothing at all.
 */
const ConnectionsSearchParams = z.object({ error: z.string().optional() });

/** What a person runs, for each provider that takes a host. */
const HOSTED_PROVIDER_NAME: Record<GitProvider, string> = {
  github: "GitHub Enterprise Server",
  gitlab: "self-managed GitLab",
};

interface ConnectionsPageProps {
  searchParams: Promise<z.input<typeof ConnectionsSearchParams>>;
}

/**
 * Where your work can go, which is a different question from who you are.
 *
 * The provider you signed in with is already here — you do not "connect GitHub"
 * after signing in with GitHub, which is asking somebody to say the same thing
 * twice. What you add here is a SECOND destination, and the case that motivates
 * it is ordinary rather than exotic: a repository moving from one provider to
 * another, with both live until the cutover.
 */
export default async function ConnectionsPage({ searchParams }: ConnectionsPageProps) {
  const session = await auth();
  // `proxy.ts` already refuses an unauthenticated visitor. This guards the
  // narrower gap `designs/page.tsx` guards: `User.id` is optional on Auth.js's
  // own type.
  if (!session?.user?.id) redirect("/sign-in");

  /*
   * **From the session, and the whole page except one list is built from it.**
   * Which providers are connected, where each lives and what to offer adding
   * are all facts the token already carries. What needs a request is only each
   * connection's CAPABILITY, and that is deferred to `Connections` below.
   */
  const summaries = session.connections ?? [];
  const connected = new Set(summaries.map((connection) => connection.connectionKey));
  const gitProviders = findConnectableGitProviders(env);
  const addable = gitProviders.filter(
    (gitProvider) =>
      !connected.has(buildConnectionKey(gitProvider, DEFAULT_GIT_PROVIDER_HOST[gitProvider])),
  );

  /*
   * Where each connection's second consent lives, keyed the same way the list
   * is. Computed here rather than in the component because it reads `env`, and
   * a Client Component reading env reads `undefined` for everything.
   */
  const installUrls = Object.fromEntries(
    summaries
      .filter((connection) => connection.gitProvider === "github")
      .map((connection) => [connection.connectionKey, buildInstallUrl(env, connection.host)])
      .filter(([, url]) => url !== undefined),
  ) as Record<string, string>;

  const hostedProviderNames: string[] = [];
  for (const gitProvider of gitProviders)
    hostedProviderNames.push(HOSTED_PROVIDER_NAME[gitProvider]);

  const parsedParams = ConnectionsSearchParams.safeParse(await searchParams);
  const failure = parsedParams.success ? toFailure(parsedParams.data.error) : undefined;

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        title="Connections"
        lede="Where your designs can go. Signing in connects that Git provider; add another to keep a second destination live."
      />

      {failure && (
        <p role="alert" className="border border-destructive/40 px-3 py-2 text-sm text-destructive">
          {failure}
        </p>
      )}

      {/*
        **Only this list waits.** Everything above and below it is session data,
        so a boundary here lets the page's structure arrive at once and the one
        thing that needs a provider round trip fill in after — rather than the
        heading, the error and the "add another" buttons all being held back by
        it. The row count is known, so the skeleton stands in for exactly what
        lands.
      */}
      <Suspense fallback={<ConnectionListSkeleton connections={summaries.length} />}>
        <Connections summaries={summaries} installUrls={installUrls} />
      </Suspense>

      {addable.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">
            {summaries.length === 0 ? "Connect a Git provider" : "Add another"}
          </h2>
          <div className="flex flex-wrap gap-2">
            {addable.map((gitProvider) => (
              /*
               * An anchor wearing `buttonVariants`, not a `Button` rendering as
               * one: this navigates, and `Button` with `nativeButton={false}`
               * would announce a link as a button. Plain `<a>` rather than
               * `Link` because the target is a Route Handler — a client
               * navigation lands in the router instead of at the redirect.
               */
              <a
                key={gitProvider}
                href={`/connect/${gitProvider}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <GitProviderMark gitProvider={gitProvider} data-icon="inline-start" />
                Connect {GIT_PROVIDER_NAME[gitProvider]}
              </a>
            ))}
          </div>
        </div>
      )}

      {gitProviders.length > 0 && (
        <form method="get" className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">A host you run</h2>
          <p className="text-sm leading-snug text-muted-foreground">
            Give the host of your {hostedProviderNames.join(" or ")}. Write no scheme and no path.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              name="host"
              required
              placeholder="git.acme.com"
              aria-label="Git provider host"
              className="w-56"
            />
            {/*
              One form, one button per gitProvider, each with its own `formAction`.
              A native GET submit builds `?host=…` on the button's URL, so the
              whole control needs no client state and no select.
            */}
            {gitProviders.map((gitProvider) => (
              <Button
                key={gitProvider}
                type="submit"
                variant="outline"
                size="sm"
                formAction={`/connect/${gitProvider}`}
              >
                <GitProviderMark gitProvider={gitProvider} data-icon="inline-start" />
                {GIT_PROVIDER_NAME[gitProvider]}
              </Button>
            ))}
          </div>
        </form>
      )}
    </PageShell>
  );
}

/**
 * Every connection's summary, with `capability` re-derived from the provider.
 *
 * Only for connections there is a port for — a GitLab connection keeps what it
 * was given, because nothing here can check it and overwriting a true value
 * with a guess is worse than leaving it.
 */
async function derivedCapabilities(summaries: PublicConnection[]): Promise<PublicConnection[]> {
  const connections = await readCurrentConnections();

  return Promise.all(
    summaries.map(async (summary) => {
      const port = createGitProviderPort(connections[summary.connectionKey] ?? EMPTY_CONNECTION);
      if (!port) return summary;

      const listing = await port.listRepositories();
      const capability = toCapability(listing, summary.capability);
      return { ...summary, capability };
    }),
  );
}

interface ConnectionsProps {
  summaries: PublicConnection[];
  installUrls: Record<string, string>;
}

/**
 * The connections, with each one's capability as the provider answers it.
 *
 * **Derived here as well as on `/repositories`, because two pages disagreeing
 * about the same fact is worse than a request.** The stored capability is
 * written when an installation completes; it goes stale the moment somebody
 * revokes one, and this page would then say "with repository access" beside a
 * repository list that is empty. `install.ts` has the argument for deriving
 * rather than believing — this is the same argument applied to a value we
 * ourselves wrote earlier.
 */
async function Connections({ summaries, installUrls }: ConnectionsProps) {
  const connections = await derivedCapabilities(summaries);
  return <ConnectionList connections={connections} installUrls={installUrls} />;
}

/**
 * A connection that cannot produce a port, for the key that names nothing.
 *
 * A summary with no matching credential should not happen — both come off the
 * same token — and if it ever does, the honest answer is "not readable" rather
 * than a crash on a page whose job is to show what is connected.
 */
const EMPTY_CONNECTION = {
  gitProvider: "github",
  host: "github.com",
  capability: "identity",
  source: "connect",
  credential: { kind: "expired" },
} as const;

/**
 * The copy lives here rather than in the redirect, because a reason travels in
 * a URL the user can edit and a sentence should not.
 *
 * Keyed by `ConnectFailure`, so a slug the routes can mint and this cannot
 * spell is a build failure rather than a blank space where a message should be.
 */
const FAILURES: Record<ConnectFailure, string> = {
  state: "That connection request could not be verified. Start it again from this page.",
  declined: "Access was not granted. Nothing changed.",
  exchange: "That Git provider would not complete the connection. Try again.",
  "unknown-provider": "That Git provider is not available on this deployment.",
  "bad-host": "That is not a hostname. Give the host on its own, with no scheme and no path.",
};

/** Anything else in `?error=` is somebody editing the URL, and says nothing. */
const toFailure = (reason: string | undefined): string | undefined =>
  reason !== undefined && reason in FAILURES ? FAILURES[reason as ConnectFailure] : undefined;
