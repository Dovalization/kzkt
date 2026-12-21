import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";

import type {
  GitProvider,
  GitProviderCapability,
  GitProviderConnections,
} from "@/git-provider/identity";

/**
 * Where each Git provider answers, and what the app asks it for.
 *
 * Pure, and taking the environment as an argument rather than importing it, for
 * the reason `sso.ts` does the same: a rule that reads `process.env` at the
 * point of decision is a rule no test can put in a state. The one caller that
 * has an environment passes `env`.
 *
 * **Every endpoint is built from a host.** Not because self-hosting is an
 * option somebody might take, but because it is the shape of the customer this
 * is for: GitHub Enterprise Server answers at `https://<host>/api/v3` and
 * self-managed GitLab at `https://<host>/api/v4`, and `api.github.com` is the
 * default for one provider rather than a fact about providers.
 */

export interface GitProviderEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  /** No trailing slash, so callers join with a leading one and get one. */
  apiBaseUrl: string;
}

export const buildEndpoints = (gitProvider: GitProvider, host: string): GitProviderEndpoints =>
  gitProvider === "github"
    ? {
        authorizeUrl: `https://${host}/login/oauth/authorize`,
        tokenUrl: `https://${host}/login/oauth/access_token`,
        // The one asymmetry in the table, and it is GitHub's: the hosted
        // service puts its API on a separate host, and every Enterprise Server
        // puts it on a path.
        apiBaseUrl:
          host === DEFAULT_GIT_PROVIDER_HOST.github
            ? "https://api.github.com"
            : `https://${host}/api/v3`,
      }
    : {
        authorizeUrl: `https://${host}/oauth/authorize`,
        tokenUrl: `https://${host}/oauth/token`,
        apiBaseUrl: `https://${host}/api/v4`,
      };

export const CONNECT_SCOPES: Record<GitProvider, string> = {
  github: "read:user user:email",
  gitlab: "read_user write_repository",
};

/**
 * What an OAuth grant on this provider actually yields, which is the asymmetry
 * above stated as a value rather than left for each caller to remember.
 */
export const GRANTED_CAPABILITY: Record<GitProvider, GitProviderCapability> = {
  github: "identity",
  gitlab: "repositories",
};

/** How each provider spells its own name. */
export const GIT_PROVIDER_NAME: Record<GitProvider, string> = {
  github: "GitHub",
  gitlab: "GitLab",
};

/** What a deployment registers with a provider so users can connect it. */
export interface GitProviderClient {
  clientId: string;
  clientSecret: string;
}

export interface GitProviderEnvironment {
  AUTH_GITHUB_ID?: string | undefined;
  AUTH_GITHUB_SECRET?: string | undefined;
  AUTH_GITHUB_HOST: string;
  AUTH_GITLAB_ID?: string | undefined;
  AUTH_GITLAB_SECRET?: string | undefined;
  AUTH_GITLAB_HOST: string;
}

/** The one host where this deployment's client for a provider is registered. */
export const findClientHost = (
  environment: GitProviderEnvironment,
  gitProvider: GitProvider,
): string =>
  gitProvider === "github" ? environment.AUTH_GITHUB_HOST : environment.AUTH_GITLAB_HOST;

/**
 * The client credentials for a provider at a host, or nothing when this deployment registered no
 * client there.
 *
 * A Git provider issues a client for one host, so the host is part of the lookup: a client is
 * never offered for a host other than its own. All-or-nothing too, because a half-configured
 * provider fails at the token exchange after somebody has already granted access.
 */
export const toGitProviderClient = (
  environment: GitProviderEnvironment,
  gitProvider: GitProvider,
  host: string,
): GitProviderClient | undefined => {
  if (host.trim().toLowerCase() !== findClientHost(environment, gitProvider)) return undefined;

  const clientId =
    gitProvider === "github" ? environment.AUTH_GITHUB_ID : environment.AUTH_GITLAB_ID;
  const clientSecret =
    gitProvider === "github" ? environment.AUTH_GITHUB_SECRET : environment.AUTH_GITLAB_SECRET;

  if (!clientId || !clientSecret) return undefined;
  return { clientId, clientSecret };
};

/**
 * The providers that the app does not offer now, whatever a deployment registers. A session drops a
 * connection from before (`toServedConnections`), so no credential stays where nobody can see it.
 *
 * GitLab: the scopes that the app asks for do not cover the list of projects, so a new connection
 * would find no repository. Take GitLab out of this list to offer it again.
 */
const GIT_PROVIDERS_ON_HOLD: readonly GitProvider[] = ["gitlab"];

const isGitProviderOffered = (gitProvider: GitProvider): boolean =>
  !GIT_PROVIDERS_ON_HOLD.includes(gitProvider);

/** Which providers this deployment can offer at all. */
export const findConnectableGitProviders = (environment: GitProviderEnvironment): GitProvider[] =>
  (["github", "gitlab"] as const)
    .filter(isGitProviderOffered)
    .filter((gitProvider) =>
      toGitProviderClient(environment, gitProvider, findClientHost(environment, gitProvider)),
    );

/**
 * The connections with each one away from its provider's client marked `unavailable`, and without
 * those of a provider on hold.
 *
 * A session can hold a connection that this deployment has no client for: it was made before the
 * client was bound to its host, or the host of the client changed. Its token goes nowhere, so the
 * git proxy and the port refuse it, and the user sees that the Git provider is not available here.
 */
export const toServedConnections = (
  connections: GitProviderConnections,
  environment: GitProviderEnvironment,
): GitProviderConnections =>
  Object.fromEntries(
    Object.entries(connections)
      .filter(([, connection]) => isGitProviderOffered(connection.gitProvider))
      .map(([connectionKey, connection]) => [
        connectionKey,
        connection.credential.kind === "active" &&
        !toGitProviderClient(environment, connection.gitProvider, connection.host)
          ? { ...connection, credential: { kind: "unavailable" } }
          : connection,
      ]),
  );
