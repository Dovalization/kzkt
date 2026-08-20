import { DEFAULT_GIT_PROVIDER_HOST } from "@/shared/infra/git-provider-identity";

import type { GitProvider, GitProviderCapability } from "@/shared/infra/git-provider-identity";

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

export const endpointsFor = (gitProvider: GitProvider, host: string): GitProviderEndpoints =>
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

/**
 * What the app asks a user for, per provider, and no more.
 *
 * **GitHub asks for identity only.** The alternative an OAuth App would need is
 * `repo`, which grants access to EVERY repository the user can reach, and
 * choosing not to ask for that is the reason this is a GitHub App at all. What
 * the App may do to a repository is declared on the App and granted per
 * repository at installation — a second consent screen, which is why a
 * `github` connection arrives as `identity` and is upgraded later rather than
 * asked for up front.
 *
 * Not `administration`, which is what creating a repository needs — and that is
 * an open question again rather than a closed one. Whether KZKT creates
 * repositories was reopened 2026-08-20 and deferred to Phase 31, where a design
 * first needs somewhere to go with no repository yet and the trade can be
 * judged against a real first run. `docs/MILESTONE-29.md`.
 *
 * **GitLab has no installation, so the OAuth grant is the whole of it** and it
 * is account-wide. That asymmetry is not a wrinkle in this model, it is a real
 * difference between the two products, and the honest consequence is that a
 * GitLab connection is coarser than a GitHub one and its consent screen says so.
 */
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
  gitlab: "repos",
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
  AUTH_GITLAB_ID?: string | undefined;
  AUTH_GITLAB_SECRET?: string | undefined;
}

/**
 * The client credentials for a provider, or nothing when this deployment has not
 * registered one.
 *
 * All-or-nothing, the same shape `ssoConfigFrom` uses and for the same reason:
 * a half-configured provider is not one that mostly works, it is one that fails at
 * the token exchange after somebody has already granted access. Returning the
 * pair rather than a boolean is what stops the caller reading the same two
 * variables again and narrowing them a second time.
 *
 * GitLab being absent is the ordinary case rather than a misconfiguration — a
 * deployment that has not registered a GitLab application offers no GitLab
 * button, which is how a second provider stays invisible to anybody who does not
 * have one.
 */
export const gitProviderClientFrom = (
  environment: GitProviderEnvironment,
  gitProvider: GitProvider,
): GitProviderClient | undefined => {
  const clientId =
    gitProvider === "github" ? environment.AUTH_GITHUB_ID : environment.AUTH_GITLAB_ID;
  const clientSecret =
    gitProvider === "github" ? environment.AUTH_GITHUB_SECRET : environment.AUTH_GITLAB_SECRET;

  if (!clientId || !clientSecret) return undefined;
  return { clientId, clientSecret };
};

/** Which providers this deployment can offer at all. */
export const connectableGitProviders = (environment: GitProviderEnvironment): GitProvider[] =>
  (["github", "gitlab"] as const).filter((gitProvider) =>
    gitProviderClientFrom(environment, gitProvider),
  );
