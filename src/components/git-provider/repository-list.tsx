import { ConnectionLink } from "@/components/git-provider/connection-link";
import { ConnectionStep } from "@/components/git-provider/connection-step";
import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";

import type { ConnectionStanding } from "@/git-provider/connection-standing";
import type { GitProvider } from "@/git-provider/identity";
import type { LocalStore } from "@/workspace/local-store";

interface RepositoryListProps {
  /** Whose browser to check for a working copy of each of these. */
  store: LocalStore;
  standing: ConnectionStanding;
  gitProvider: GitProvider;
  host: string;
  /** False where there is nothing to install: GitLab, or an OAuth App. */
  canChooseRepositories: boolean;
}

export function RepositoryList({
  store,
  standing,
  gitProvider,
  host,
  canChooseRepositories,
}: RepositoryListProps) {
  const gitProviderName = GIT_PROVIDER_NAME[gitProvider];
  if (standing.kind === "not-served") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        This Git provider is not available on this deployment now.
      </p>
    );
  }

  if (standing.kind === "refused") {
    return (
      <ConnectionStep
        steps={[{ kind: "connect", gitProvider, host, label: `Reconnect ${gitProviderName}` }]}
      >
        {gitProviderName} refused this connection, so KZKT cannot read your repositories. Reconnect
        to use it again.
      </ConnectionStep>
    );
  }

  if (standing.kind === "no-answer") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        {gitProviderName} could not be reached just now, so this list is not what it holds. Nothing
        is wrong with the connection — try again in a moment.
      </p>
    );
  }

  const choice = { kind: "choose-repositories", gitProvider, host } as const;
  const choiceLabel = `Add repositories on ${gitProviderName}`;

  if (standing.kind === "nothing-chosen") {
    return (
      <ConnectionStep steps={canChooseRepositories ? [{ ...choice, label: choiceLabel }] : []}>
        {canChooseRepositories
          ? `Connected to ${gitProviderName}. Add the repositories that hold your designs.`
          : `Connected to ${gitProviderName}, and no repositories came back.`}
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
        <RemoteRepositoryRows store={store} repositories={standing.repositories} />
      </div>
      {canChooseRepositories && (
        <ConnectionLink action={choice} className="text-sm underline underline-offset-4">
          {choiceLabel}
        </ConnectionLink>
      )}
    </div>
  );
}
