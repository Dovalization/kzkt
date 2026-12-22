import { ConnectionLink } from "@/components/git-provider/connection-link";
import { ConnectionStep } from "@/components/git-provider/connection-step";
import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";

import type { GitProvider, GitProviderCapability } from "@/git-provider/identity";
import type { ProviderRepository, RepositoryListing } from "@/git-provider/port";
import type { LocalStore } from "@/workspace/local-store";

interface RepositoryListProps {
  /** Whose browser to check for a working copy of each of these. */
  store: LocalStore;
  repositories: ProviderRepository[];
  capability: GitProviderCapability;
  /**
   * Whether the provider could answer at all.
   *
   * Separate from `capability`, which describes what a WORKING credential can
   * reach. A rejected one reaches nothing and that is not the same fact.
   */
  listing: RepositoryListing["kind"];
  gitProvider: GitProvider;
  host: string;
  /** False where there is nothing to install: GitLab, or an OAuth App. */
  canChooseRepositories: boolean;
  /** False where this deployment has no client for the connection, so a reconnect is refused. */
  canReconnect: boolean;
}

export function RepositoryList({
  store,
  repositories,
  capability,
  listing,
  gitProvider,
  host,
  canChooseRepositories,
  canReconnect,
}: RepositoryListProps) {
  const gitProviderName = GIT_PROVIDER_NAME[gitProvider];
  if (listing === "unauthorized") {
    if (!canReconnect) {
      return (
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">
          This Git provider is not available on this deployment now.
        </p>
      );
    }
    return (
      <ConnectionStep
        steps={[{ kind: "connect", gitProvider, host, label: `Reconnect ${gitProviderName}` }]}
      >
        {gitProviderName} refused this connection, so KZKT cannot read your repositories. Reconnect
        to use it again.
      </ConnectionStep>
    );
  }

  if (listing === "unavailable") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        {gitProviderName} could not be reached just now, so this list is not what it holds. Nothing
        is wrong with the connection — try again in a moment.
      </p>
    );
  }

  const choice = { kind: "choose-repositories", gitProvider, host } as const;
  const choiceLabel = `Choose repositories on ${gitProviderName}`;

  if (repositories.length === 0) {
    return (
      <ConnectionStep steps={canChooseRepositories ? [{ ...choice, label: choiceLabel }] : []}>
        {capability === "repositories"
          ? `Connected to ${gitProviderName}, and no repositories came back.`
          : `Connected to ${gitProviderName}. Choose which repositories KZKT may use.`}
      </ConnectionStep>
    );
  }

  /*
    The rows are a Client Component because the local half of each one is in
    IndexedDB. Everything above this line is still server-rendered: the three
    empty states need no browser and each sends somebody somewhere different.
  */
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="w-full">
        <RemoteRepositoryRows store={store} repositories={repositories} />
      </div>
      {canChooseRepositories && (
        <ConnectionLink action={choice} className="text-sm underline underline-offset-4">
          {choiceLabel}
        </ConnectionLink>
      )}
    </div>
  );
}
