import { Suspense } from "react";
import Link from "next/link";

import { requireAccountStore } from "@/app/designs/session-store";
import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { NoAddressNotice } from "@/components/designs/no-address-notice";
import { HostRepositories } from "@/components/git-provider/host-repositories";
import { TemplateOffer } from "@/components/git-provider/template-offer";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { PageHeading, PageSection, PageShell } from "@/components/ui/page-shell";
import { RepositoryListSkeleton } from "@/components/ui/skeletons";
import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { NewDesign } from "@/components/workspace/new-design";
import { RecentDesigns } from "@/components/workspace/recent-designs";
import { WorkspaceList } from "@/components/workspace/workspace-list";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import { hasOwnAddress, SHARED_STORE } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs",
};

/**
 * Every way to a design, at the root of the address chain.
 *
 * Two halves, and they answer different questions: what this browser is
 * holding, and which servers you can reach. Phase 30 declined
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
  const { store, author } = await requireAccountStore();

  // The redacted summary would do here, but the full set is already what
  // `readCurrentConnections` returns and nothing below it leaves the server.
  const connections = Object.values(await readCurrentConnections());
  const isAddressed = hasOwnAddress(store);
  const newDesign = isAddressed ? <NewDesign store={store} author={author} /> : undefined;
  const recentStores = [store, SHARED_STORE];

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        title="Designs"
        lede="A design lives in a git repository — one in this browser, one on a host you have connected, or the same one in both places."
        /*
          On the page rather than on a section, because it is no longer about
          one: the dialog asks WHERE, so it belongs to the page that lists every
          where. It also outlives its old section, which does not exist until
          this browser holds a design of its own.
        */
        actions={newDesign}
      />

      {/*
        The workspace is per signed-in person, so two accounts on one browser
        never share a disk. `store.workspaceId` is the same value the canvas
        threads through as `RepositoryHome.workspaceId`.
      */}
      {/*
        Where you were, above where everything is. It renders nothing until
        somebody has opened something, so a first visit is not a heading over a
        rule.
      */}
      {isAddressed && <EncryptLocalDesigns store={store} />}
      {isAddressed ? <RecentDesigns stores={recentStores} /> : <NoAddressNotice />}

      {/*
        The control sits beside the heading rather than above the list, which is
        where the repository page already puts "New design". What was on the
        page — a name field, a paragraph about what a design with no remote is, and a
        standing warning about storage — is in the dialog now: it is all about
        the design you are ABOUT to make, and none of it was true of the ones
        already listed underneath it.
      */}
      {/*
        A location, listed beside the other locations — it renders itself, and
        renders nothing when this browser holds no design of its own.
      */}
      {isAddressed && <WorkspaceList store={store} />}
      <WorkspaceList store={SHARED_STORE} emptyText="Nothing shared in this browser." />

      {connections.length === 0 ? (
        <PageSection title="Hosts">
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
          exist: Phase 38 deleted a cross-host browser because it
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
              <HostRepositories store={store} connection={connection} />
            </Suspense>
          </PageSection>
        ))
      )}

      <TemplateOffer gitProvider="github" host={DEFAULT_GIT_PROVIDER_HOST.github} />
    </PageShell>
  );
}
