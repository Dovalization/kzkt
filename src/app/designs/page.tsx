import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { HostRepositories } from "@/components/git-provider/host-repositories";
import { StarterOffer } from "@/components/git-provider/starter-offer";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { PageHeading, PageSection, PageShell } from "@/components/ui/page-shell";
import { RepositoryListSkeleton } from "@/components/ui/skeletons";
import { NewDesign } from "@/components/workspace/new-design";
import { RecentDesigns } from "@/components/workspace/recent-designs";
import { WorkspaceList } from "@/components/workspace/workspace-list";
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

  // Captured, because the narrowing above does not survive into a callback.
  const workspaceId = session.user.id;

  // The redacted summary would do here, but the full set is already what
  // `currentConnections` returns and nothing below it leaves the server.
  const connections = Object.values(await currentConnections());

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        title="Designs"
        lede="A design lives in a git repository — one in this browser, one on a server you have connected, or the same one in both places."
        /*
          On the page rather than on a section, because it is no longer about
          one: the dialog asks WHERE, so it belongs to the page that lists every
          where. It also outlives its old section, which does not exist until
          this browser holds a design of its own.
        */
        actions={
          <NewDesign
            workspaceId={workspaceId}
            author={{
              name: session.user.name ?? "KZKT user",
              email: session.user.email ?? "noreply@kzkt.dev",
            }}
          />
        }
      />

      {/*
        The workspace is per signed-in person, so two accounts on one browser
        never share a disk. `workspaceId` is the same value the canvas
        threads through as `RepositoryHome.workspaceId`.
      */}
      {/*
        Where you were, above where everything is. It renders nothing until
        somebody has opened something, so a first visit is not a heading over a
        rule.
      */}
      <RecentDesigns workspaceId={workspaceId} />

      {/*
        The control sits beside the heading rather than above the list, which is
        where the repository page already puts "New design". What was on the
        page — a name field, a paragraph about what a local design is, and a
        standing warning about storage — is in the dialog now: it is all about
        the design you are ABOUT to make, and none of it was true of the ones
        already listed underneath it.
      */}
      {/*
        A location, listed beside the other locations — it renders itself, and
        renders nothing when this browser holds no design of its own.
      */}
      <WorkspaceList workspaceId={workspaceId} />

      {connections.length === 0 ? (
        <PageSection title="Servers">
          <p className="py-6 text-sm leading-relaxed text-muted-foreground">
            Nothing connected.{" "}
            <Link href={sceneHref.connections()} className="underline underline-offset-4">
              Connect a Git provider
            </Link>{" "}
            to read designs out of a repository.
          </p>
        </PageSection>
      ) : (
        /*
          **A section per connection, each asking its own provider.** This page
          named the servers and made you pick one before it would show a
          repository — which is a whole page for a single list, and with one
          connection it is a page with nothing else on it at all.

          The heading is the link, so the host's own page is still one click
          away for a server with more repositories than belong here.

          Each is its own boundary, which is the whole reason this is allowed to
          exist: `docs/MILESTONE-38.md` deleted a cross-host browser because it
          fanned out a call per connection BEFORE ANYTHING RENDERED, and that
          page had no boundaries. These render at once and fill in separately.
        */
        connections.map((connection) => (
          <PageSection
            key={`${connection.gitProvider}:${connection.host}`}
            title={
              <span className="flex items-center gap-2">
                <GitProviderMark gitProvider={connection.gitProvider} className="size-4" />
                {connection.host}
              </span>
            }
            href={sceneHref.host(connection.host)}
          >
            <Suspense fallback={<RepositoryListSkeleton host={connection.host} />}>
              <HostRepositories workspaceId={workspaceId} connection={connection} />
            </Suspense>
          </PageSection>
        ))
      )}

      <StarterOffer gitProvider="github" host={DEFAULT_GIT_PROVIDER_HOST.github} />
    </PageShell>
  );
}
