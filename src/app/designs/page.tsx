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
import { DesignsTable } from "@/components/workspace/designs-table";
import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { NewDesign } from "@/components/workspace/new-design";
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
  const localStores = isAddressed ? [store, SHARED_STORE] : [SHARED_STORE];
  const isGitProviderServed = gitProviders.length > 0;

  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        title="Designs"
        lede="Designs live in this browser or in a remote git repository."
        actions={newDesign}
      />

      {isAddressed ? <EncryptLocalDesigns store={store} /> : <NoAddressNotice />}
      <DesignsTable stores={localStores} />

      {connections.length === 0 ? (
        <PageSection title="Hosts">
          <p className="py-6 text-sm leading-relaxed text-muted-foreground">
            {isGitProviderServed ? (
              <>
                Nothing connected.{" "}
                <Link href={sceneHref.connections()} className="underline underline-offset-4">
                  Connect a Git provider
                </Link>{" "}
                to read designs out of a repository.
              </>
            ) : (
              "This deployment has no Git provider. Designs stay in this browser."
            )}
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

      {isGitProviderServed && (
        <TemplateOffer gitProvider="github" host={DEFAULT_GIT_PROVIDER_HOST.github} />
      )}
    </PageShell>
  );
}
