import "server-only";

import { isAwaitingRefresh } from "@/git-provider/identity";
import { createGithubPort } from "@/git-provider/storage/github/adapter";
import { createGitlabPort } from "@/git-provider/storage/gitlab/adapter";

import type { GitProvider, GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort } from "@/git-provider/port";

/**
 * The one place a connection becomes a client.
 *
 * **Both providers, since Phase 43.** This returned nothing for GitLab and said
 * so honestly — "connected and not yet readable" was an ordinary state, because
 * Phase 29.5 built the connection on purpose and speaking the API was a later
 * slice. That slice is built; the surface it apologised to now gets rows.
 *
 * It still returns nothing for a dead credential, which was always the other
 * half of the answer and is unrelated to the provider: a port built on an
 * expired connection would fail on its first call with a 401 nobody could
 * explain, where the absence sends somebody to reconnect.
 *
 * A `Record` rather than a chain of `if`s, so a third provider is a key that
 * fails to compile until it has an adapter — the same shape `TEXT_TONE` uses
 * for the same reason.
 */
const ADAPTERS: Record<GitProvider, (connection: GitProviderConnection) => GitProviderPort> = {
  github: createGithubPort,
  gitlab: createGitlabPort,
};

export const createGitProviderPort = (
  connection: GitProviderConnection,
): GitProviderPort | undefined => {
  if (connection.credential.status !== "active") return undefined;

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
