import "server-only";

import { RepositoryList } from "@/components/git-provider/repository-list";
import {
  canChooseRepositories,
  fetchConnectionStanding,
} from "@/git-provider/storage/read-connection-standing";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { LocalStore } from "@/workspace/local-store";

interface HostRepositoriesProps {
  /** Passed through so each row can say whether this browser holds it. */
  store: LocalStore;
  connection: GitProviderConnection;
}

export async function HostRepositories({ store, connection }: HostRepositoriesProps) {
  const standing = await fetchConnectionStanding(connection);
  const hasChoicePage = canChooseRepositories(connection);

  return (
    <RepositoryList
      store={store}
      standing={standing}
      gitProvider={connection.gitProvider}
      host={connection.host}
      canChooseRepositories={hasChoicePage}
    />
  );
}
