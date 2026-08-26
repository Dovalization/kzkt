import "server-only";

import { githubPort } from "@/git-provider/storage/github/adapter";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort } from "@/git-provider/port";

/**
 * The one place a connection becomes a client.
 *
 * **Returns nothing rather than throwing for a provider with no adapter.** A
 * GitLab connection is a thing this app can legitimately hold — Phase 29.5
 * built that on purpose — and speaking GitLab's API is Phase 43. So "connected
 * and not yet readable" is an ordinary state with an honest answer, not an
 * exception to catch. The surface says "reading GitLab repositories is not
 * built yet" and the connection stays exactly as valid as it was.
 *
 * It also returns nothing for a dead credential, which is the same shape of
 * answer for a different reason: an expired connection needs reconnecting, and
 * a port built on it would fail on its first call with a 401 nobody could
 * explain.
 */
export const gitProviderPort = (connection: GitProviderConnection): GitProviderPort | undefined => {
  if (connection.credential.status !== "active") return undefined;
  if (connection.gitProvider !== "github") return undefined;

  return githubPort(connection);
};
