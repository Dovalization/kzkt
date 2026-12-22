import "server-only";

import { RepositoryList } from "@/components/git-provider/repository-list";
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

  return (
    <RepositoryList
      store={store}
      repositories={entry.repositories}
      capability={entry.capability}
      listing={entry.listing}
      gitProvider={connection.gitProvider}
      host={connection.host}
      canChooseRepositories={entry.installUrl !== undefined}
      canReconnect={connection.credential.kind !== "unavailable"}
    />
  );
}
