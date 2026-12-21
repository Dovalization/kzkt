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
import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { buildConnectionKey, DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { buildInstallUrl } from "@/git-provider/install";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import { env } from "@/shared/infra/env";
import { hasOwnAddress, SHARED_STORE } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs",
};

/**
 * Every way to a design, at the root of the address chain.
 *
 * Connections come off the JWT.
 */
export default async function DesignsPage() {
  const { store, author } = await requireAccountStore();

  // The redacted summary would do here, but the full set is already what
  // `readCurrentConnections` returns and nothing below it leaves the server.
  const connectionsByKey = await readCurrentConnections();
  const connections = Object.values(connectionsByKey);
  const isAddressed = hasOwnAddress(store);
  const gitProviders = findConnectableGitProviders(env).map((gitProvider) => {
    const host = findClientHost(env, gitProvider);
    return {
      gitProvider,
      isConnected: buildConnectionKey(gitProvider, host) in connectionsByKey,
      repositoryChoiceUrl:
        gitProvider === "github" ? buildInstallUrl(env, host) : `https://${host}/projects/new`,
    };
  });
  const newDesign = isAddressed ? (
    <NewDesign store={store} author={author} gitProviders={gitProviders} />
  ) : undefined;
  const recentStores = [store, SHARED_STORE];

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        title="Designs"
        lede="Designs live in this browser or in a remote git repository."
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
