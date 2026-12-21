import { describe, expect, it } from "vitest";

import {
  buildEndpoints,
  CONNECT_SCOPES,
  findConnectableGitProviders,
  GRANTED_CAPABILITY,
  toGitProviderClient,
  toServedConnections,
} from "@/git-provider/config";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * Where each Git provider answers, and what the app asks it for.
 *
 * The scope assertions moved here from `git-provider-identity.test.ts` when the
 * scopes did: there is one table naming every provider's ask, and the test that
 * guards it belongs beside it.
 */

/** The hosts a deployment has when it names none. */
const HOSTS = { AUTH_GITHUB_HOST: "github.com", AUTH_GITLAB_HOST: "gitlab.com" };
const GITHUB = { ...HOSTS, AUTH_GITHUB_ID: "id", AUTH_GITHUB_SECRET: "secret" };
const GITLAB = { ...HOSTS, AUTH_GITLAB_ID: "id", AUTH_GITLAB_SECRET: "secret" };

describe("what the app asks a user for", () => {
  it("asks GitHub for identity and nothing that touches a repository", () => {
    // The whole reason this is a GitHub App: an OAuth App would need `repo`,
    // which grants every repository the user can reach. What the App may do to
    // a repository is granted per-repository at installation instead.
    expect(CONNECT_SCOPES.github).not.toMatch(/\brepo\b/);
    expect([...CONNECT_SCOPES.github.split(" ")].sort()).toEqual(["read:user", "user:email"]);
  });

  it("asks for nothing that can create or delete a repository, on either", () => {
    // `POST /user/repos` needs `administration`, and it reads at install time
    // as "can create and delete your repositories". KZKT never creates one —
    // the user picks one or makes one. Phase 29.
    Object.values(CONNECT_SCOPES).forEach((scopes) => {
      expect(scopes).not.toMatch(/admin/);
      expect(scopes).not.toMatch(/delete/);
    });
  });

  it("gets a coarser grant from GitLab than from GitHub, and says which", () => {
    // Not a wrinkle in the model — a real difference between the products.
    // GitHub grants repository access by installation on chosen repositories;
    // GitLab has no installation, so the OAuth grant is the whole of it and it
    // is account-wide. The consent screen a user sees differs accordingly.
    expect(GRANTED_CAPABILITY.github).toBe("identity");
    expect(GRANTED_CAPABILITY.gitlab).toBe("repositories");
    expect(CONNECT_SCOPES.gitlab).toMatch(/write_repository/);
  });
});

describe("where a provider answers", () => {
  it("puts GitHub's hosted API on its own host", () => {
    expect(buildEndpoints("github", "github.com")).toEqual({
      authorizeUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      apiBaseUrl: "https://api.github.com",
    });
  });

  it("puts an Enterprise Server's API on a path, which is the case that bites", () => {
    // The arc had reachability filed as a GitLab problem. It is not: GitHub
    // Enterprise Server is self-hosted too and answers at `/api/v3`, so no
    // provider host is a constant and `api.github.com` is a default.
    expect(buildEndpoints("github", "ghe.acme.test")).toEqual({
      authorizeUrl: "https://ghe.acme.test/login/oauth/authorize",
      tokenUrl: "https://ghe.acme.test/login/oauth/access_token",
      apiBaseUrl: "https://ghe.acme.test/api/v3",
    });
  });

  it("treats self-managed GitLab exactly like gitlab.com", () => {
    // No asymmetry to remember here: GitLab puts everything on the host it is
    // installed on, hosted or not.
    expect(buildEndpoints("gitlab", "gitlab.com").apiBaseUrl).toBe("https://gitlab.com/api/v4");
    expect(buildEndpoints("gitlab", "git.acme.test")).toEqual({
      authorizeUrl: "https://git.acme.test/oauth/authorize",
      tokenUrl: "https://git.acme.test/oauth/token",
      apiBaseUrl: "https://git.acme.test/api/v4",
    });
  });

  it("leaves no trailing slash, so a caller joining with one gets one", () => {
    expect(buildEndpoints("gitlab", "git.acme.test").apiBaseUrl).not.toMatch(/\/$/);
    expect(buildEndpoints("github", "ghe.acme.test").apiBaseUrl).not.toMatch(/\/$/);
  });
});

describe("which providers a deployment can offer", () => {
  it("offers only what it has registered credentials for", () => {
    // GitLab being absent is the ordinary case rather than a
    // misconfiguration — a deployment that has not registered a GitLab
    // application offers no GitLab button, which is how a second provider stays
    // invisible to anybody who does not have one.
    expect(findConnectableGitProviders(GITHUB)).toEqual(["github"]);
    expect(findConnectableGitProviders(HOSTS)).toEqual([]);
  });

  it("does not offer GitLab while it is on hold, and still serves a connection from before", () => {
    const both = { ...GITHUB, ...GITLAB };
    expect(findConnectableGitProviders(both)).toEqual(["github"]);
    expect(findConnectableGitProviders(GITLAB)).toEqual([]);
    expect(toGitProviderClient(both, "gitlab", "gitlab.com")).toBeDefined();
  });

  it("counts a half-configured provider as absent", () => {
    // Not one that mostly works — one that fails at the token exchange, after
    // the user has already granted access on the provider's own screen.
    expect(
      toGitProviderClient({ ...HOSTS, AUTH_GITLAB_ID: "id" }, "gitlab", "gitlab.com"),
    ).toBeUndefined();
    expect(
      toGitProviderClient({ ...HOSTS, AUTH_GITLAB_SECRET: "secret" }, "gitlab", "gitlab.com"),
    ).toBeUndefined();
    expect(findConnectableGitProviders({ ...GITHUB, AUTH_GITLAB_ID: "id" })).toEqual(["github"]);
  });

  it("reads each provider's own pair, never the other's", () => {
    // The mistake this would hide: GitLab connecting with GitHub's client id,
    // which fails at the provider with a message nobody here can improve.
    expect(toGitProviderClient({ ...GITHUB, ...GITLAB }, "github", "github.com")).toEqual({
      clientId: "id",
      clientSecret: "secret",
    });
    expect(toGitProviderClient(GITHUB, "gitlab", "gitlab.com")).toBeUndefined();
    expect(toGitProviderClient(GITLAB, "github", "github.com")).toBeUndefined();
  });
});

describe("the host of a client", () => {
  it("is the only host its client is offered for", () => {
    expect(toGitProviderClient(GITHUB, "github", "github.com")).toBeDefined();
    expect(toGitProviderClient(GITHUB, "github", "GitHub.com")).toBeDefined();
    expect(toGitProviderClient(GITHUB, "github", "ghe.acme.test")).toBeUndefined();
    expect(toGitProviderClient(GITLAB, "gitlab", "localhost:4010")).toBeUndefined();
  });

  it("is the one a deployment names, and then the default host has no client", () => {
    const selfManaged = { ...GITLAB, AUTH_GITLAB_HOST: "git.acme.test" };

    expect(toGitProviderClient(selfManaged, "gitlab", "git.acme.test")).toBeDefined();
    expect(toGitProviderClient(selfManaged, "gitlab", "gitlab.com")).toBeUndefined();

    const enterprise = { ...GITHUB, AUTH_GITHUB_HOST: "ghe.acme.test" };
    expect(findConnectableGitProviders(enterprise)).toEqual(["github"]);
  });

  it("marks a held connection away from it unavailable, and leaves the rest", () => {
    const at = (host: string): GitProviderConnection => ({
      gitProvider: "gitlab",
      host,
      capability: "repositories",
      source: "connect",
      credential: { kind: "active", accessToken: "token" },
    });
    const revoked: GitProviderConnection = { ...at("gitlab.com"), credential: { kind: "revoked" } };

    expect(
      toServedConnections({ own: at("gitlab.com"), other: at("git.example.test") }, GITLAB),
    ).toEqual({
      own: at("gitlab.com"),
      other: { ...at("git.example.test"), credential: { kind: "unavailable" } },
    });
    expect(toServedConnections({ revoked }, GITLAB)).toEqual({ revoked });
  });
});
