import "server-only";

import { RepositoryList } from "@/components/git-provider/repository-list";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { readConnectionRepositories } from "@/git-provider/storage/connection-repositories";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * What one connection can reach, asked and rendered.
 *
 * **Extracted so `/designs` can ask too.** The host page was the only place
 * this happened, which made reaching a repository a two-page walk: name the
 * servers, then pick one, then pick a repository. `/designs` now asks every
 * connection at once — each behind its own boundary, so nothing waits on
 * anything else.
 *
 * That fan-out is the thing `docs/MILESTONE-38.md` removed and has now put
 * back, and the difference is where the calls sit rather than how many there
 * are: the page it deleted made them *before anything rendered*. There were no
 * Suspense boundaries on that page when the decision was taken.
 */

interface HostRepositoriesProps {
  /** Passed through so each row can say whether this browser holds it. */
  workspaceId: string;
  connection: GitProviderConnection;
}

export async function HostRepositories({ workspaceId, connection }: HostRepositoriesProps) {
  const entry = await readConnectionRepositories(connection);

  return (
    <RepositoryList
      workspaceId={workspaceId}
      repositories={entry.repositories}
      capability={entry.capability}
      listing={entry.listing}
      installUrl={entry.installUrl}
      isReadable={entry.isReadable}
      providerName={GIT_PROVIDER_NAME[connection.gitProvider]}
    />
  );
}
