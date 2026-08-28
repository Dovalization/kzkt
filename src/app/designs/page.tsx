import Link from "next/link";
import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { StarterOffer } from "@/components/git-provider/starter-offer";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { NewLocalDesign } from "@/components/workspace/new-local-design";
import { WorkspaceList } from "@/components/workspace/workspace-list";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { currentConnections } from "@/git-provider/storage/connections";
import { auth } from "@/shared/infra/auth";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs",
};

/**
 * Every way to a design, at the root of the address chain.
 *
 * Two halves, and they answer different questions: what this browser is
 * holding, and which servers you can reach. `docs/MILESTONE-30.md` declined
 * merging the two LISTS — a merged one needs an index cache and the webhooks to
 * invalidate it — and Phase 38 did not revisit that. What it did was put them
 * on one page under one prefix, which is not the same thing.
 *
 * **The hosts cost no network.** Connections come off the JWT, so this page
 * names the servers without asking any of them anything; `/designs/<host>` is
 * where exactly one gets asked. The page this replaced listed repositories
 * across every connection at once, which meant a fan-out of provider calls
 * before anything rendered.
 *
 * The local half is client-side entirely: a workspace is repositories in
 * IndexedDB, so the only thing the server contributes to it is who you are.
 */
export default async function DesignsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  // The redacted summary would do here, but the full set is already what
  // `currentConnections` returns and nothing below it leaves the server.
  const connections = Object.values(await currentConnections());

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2 border-b border-border pb-5">
        <h1 className="text-2xl font-medium">Designs</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          A design lives in a git repository — one in this browser, one on a server you have
          connected, or the same one in both places.
        </p>
      </header>

      {/*
        The workspace is per signed-in person, so two accounts on one browser
        never share a disk. `session.user.id` is the same value the canvas
        threads through as `RepositoryHome.workspaceId`.
      */}
      <NewLocalDesign
        workspaceId={session.user.id}
        author={{
          name: session.user.name ?? "KZKT user",
          email: session.user.email ?? "noreply@kzkt.dev",
        }}
      />

      <WorkspaceList workspaceId={session.user.id} />

      <section className="flex flex-col gap-2 border-t border-border pt-5">
        <h2 className="text-base font-medium">Servers</h2>

        {connections.length === 0 ? (
          <p className="py-6 text-sm leading-relaxed text-muted-foreground">
            Nothing connected.{" "}
            <Link href={sceneHref.connections()} className="underline underline-offset-4">
              Connect a Git provider
            </Link>{" "}
            to read designs out of a repository.
          </p>
        ) : (
          <ul className="flex flex-col">
            {connections.map((connection) => (
              <li key={`${connection.gitProvider}:${connection.host}`}>
                {/* The mark carries the provider, so the name beside it went:
                    `github.com  GitHub` was the same fact twice, the way
                    `Dovalization/test-kzkt-repo  github.com` was on the
                    repository page. It stays the accessible name, because an
                    icon is not one. */}
                <Link
                  href={sceneHref.host(connection.host)}
                  className="flex items-center gap-2 py-2 transition-colors hover:bg-accent/40"
                  title={GIT_PROVIDER_NAME[connection.gitProvider]}
                >
                  <GitProviderMark
                    gitProvider={connection.gitProvider}
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="font-mono text-sm text-primary underline-offset-4 hover:underline">
                    {connection.host}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {/*
          The same offer the host page makes, at the place somebody with nothing
          actually lands. `/designs` is the root of the address chain, so a
          person who has connected GitHub and has no designs repository yet gets
          here before they get anywhere a repository could be listed.

          It renders nothing for a host that cannot use the template, which is
          why there is no condition here — `StarterOffer` owns it.
        */}
        <StarterOffer gitProvider="github" host={DEFAULT_GIT_PROVIDER_HOST.github} />
      </section>

      <div className="mt-auto border-t border-border pt-5">
        <AccountPanel />
      </div>
    </main>
  );
}
