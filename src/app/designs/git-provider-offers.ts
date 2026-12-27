import "server-only";

import { findClientHost, findConnectableGitProviders } from "@/git-provider/config";
import { buildConnectionKey } from "@/git-provider/identity";
import { buildInstallUrl } from "@/git-provider/install";
import { env } from "@/shared/infra/env";

import type { GitProviderConnections } from "@/git-provider/identity";

/** Each Git provider this deployment can connect, for the places of a new design. */
export const buildGitProviderOffers = (connectionsByKey: GitProviderConnections) =>
  findConnectableGitProviders(env).map((gitProvider) => {
    const host = findClientHost(env, gitProvider);
    return {
      gitProvider,
      isConnected: buildConnectionKey(gitProvider, host) in connectionsByKey,
      repositoryChoiceUrl:
        gitProvider === "github" ? buildInstallUrl(env, host) : `https://${host}/projects/new`,
    };
  });
