import "server-only";

import { sceneHref } from "@/app/scenes";
import { RepositoryList } from "@/components/git-provider/repository-list";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { fetchConnectionRepositories } from "@/git-provider/storage/connection-repositories";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { LocalStore } from "@/workspace/local-store";

interface HostRepositoriesProps {
  /** Passed through so each row can say whether this browser holds it. */
  store: LocalStore;
  connection: GitProviderConnection;
}

export async function HostRepositories({ store, connection }: HostRepositoriesProps) {
  const entry = await fetchConnectionRepositories(connection);
  const reconnectHref =
    connection.credential.kind === "unavailable"
      ? undefined
      : sceneHref.connect(connection.gitProvider, connection.host);

  return (
    <RepositoryList
      store={store}
      repositories={entry.repositories}
      capability={entry.capability}
      listing={entry.listing}
      installUrl={entry.installUrl}
      reconnectHref={reconnectHref}
      gitProviderName={GIT_PROVIDER_NAME[connection.gitProvider]}
    />
  );
}
