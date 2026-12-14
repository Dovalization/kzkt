import "server-only";

import { isAwaitingRefresh } from "@/git-provider/identity";
import { createGitHubPort } from "@/git-provider/storage/github/adapter";
import { createGitLabPort } from "@/git-provider/storage/gitlab/adapter";

import type { GitProvider, GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort } from "@/git-provider/port";

const ADAPTERS: Record<GitProvider, (connection: GitProviderConnection) => GitProviderPort> = {
  github: createGitHubPort,
  gitlab: createGitLabPort,
};

export const createGitProviderPort = (
  connection: GitProviderConnection,
): GitProviderPort | undefined => {
  if (connection.credential.kind !== "active") return undefined;

  const port = ADAPTERS[connection.gitProvider](connection);
  return {
    async listRepositories() {
      const listing = await port.listRepositories();
      const isRefreshPending = isAwaitingRefresh(connection.credential, Date.now());
      return listing.kind === "unauthorized" && isRefreshPending
        ? { kind: "unavailable" }
        : listing;
    },
  };
};
