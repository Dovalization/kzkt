import "server-only";

import { z } from "zod";

import { buildEndpoints } from "@/git-provider/config";
import { createGitHubClient } from "@/git-provider/storage/github/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort, ProviderRepository } from "@/git-provider/port";

/**
 * GitHub, as the port sees it.
 *
 * Every response is parsed rather than asserted, for the reason `CLAUDE.md`
 * gives about anything from outside the process: this is the network, and a
 * shape that changed is a runtime failure either way — parsed, it fails saying
 * which field.
 *
 * The parsing is deliberately narrow. GitHub's repository object has eighty
 * fields and this reads four; taking more would be inventing a coupling to a
 * schema that is not ours, and every field taken is a field GitLab's adapter
 * has to find an equivalent for.
 */

const RepositoryResponse = z.object({
  full_name: z.string(),
  default_branch: z.string(),
  private: z.boolean(),
});

const InstallationsResponse = z.object({
  installations: z.array(z.object({ id: z.number() })),
});

const InstallationRepositories = z.object({ repositories: z.array(RepositoryResponse) });

/**
 * A port bound to one credential on one host.
 *
 * A factory rather than a class, and taking the CONNECTION rather than a token,
 * so exactly one place knows how a connection becomes a client — including that
 * the host decides the base URL. A caller holding a connection never has to
 * think about `api.github.com`.
 */
export function createGitHubPort(connection: GitProviderConnection): GitProviderPort {
  if (connection.credential.status !== "active") {
    throw new Error("a port cannot be built on an expired credential");
  }

  const client = createGitHubClient({
    apiBaseUrl: buildEndpoints(connection.gitProvider, connection.host).apiBaseUrl,
    accessToken: connection.credential.accessToken,
  });

  const toRepository = (response: z.infer<typeof RepositoryResponse>): ProviderRepository => ({
    repository: {
      gitProvider: connection.gitProvider,
      host: connection.host,
      projectPath: response.full_name,
    },
    defaultBranch: response.default_branch,
    isPrivate: response.private,
  });

  return {
    /**
     * Installations first, then each one's repositories.
     *
     * `GET /user/repos` would be simpler and would be wrong: it answers what
     * the USER can reach, and a GitHub App may only touch what it was installed
     * on. Listing repositories the app cannot read would put rows in front of
     * somebody that fail when clicked.
     *
     * This is also the call `toCapability` derives from, which is why the
     * derivation costs nothing extra — the surface was already making it.
     */
    async listRepositories() {
      // Paginated like everything else. Rare to matter — thirty installations
      // is a lot — and it is one line here versus a bug that only appears for
      // somebody in many organisations, which is exactly the person whose
      // repositories are hardest to debug remotely.
      const installations = await client.fetchAllPages(
        "/user/installations?per_page=100",
        (body) => InstallationsResponse.safeParse(body).data?.installations,
      );

      // **A rejected credential is not an empty account.** This returned `[]`
      // for every failure until 2026-08-25, which the repositories page renders
      // as "you have not chosen repositories yet" — so a dead token sent
      // somebody to GitHub to redo a consent step that was already correct, and
      // redoing it could not help. A GitHub App with expiring user tokens
      // turned OFF issues no refresh token, so there is nothing to renew and
      // reconnecting really is the only remedy: the answer has to say so.
      if (installations.outcome === "failed" && installations.httpStatusCode === 401) {
        return { kind: "unauthorized" };
      }
      if (installations.outcome !== "ok") return { kind: "unavailable" };

      const perInstallation = await Promise.all(
        installations.data.map(async (installation) => {
          const answer = await client.fetchAllPages(
            `/user/installations/${installation.id}/repositories?per_page=100`,
            (body) => InstallationRepositories.safeParse(body).data?.repositories,
          );
          return answer.outcome === "ok" ? answer.data : [];
        }),
      );

      // One installation failing must not empty the list: a user with access
      // through two organisations should still see the one that answered. That
      // is a PARTIAL failure and stays partial — unlike the total one above,
      // where nothing could be listed at all.
      return { kind: "listed", repositories: perInstallation.flat().map(toRepository) };
    },
  };
}
