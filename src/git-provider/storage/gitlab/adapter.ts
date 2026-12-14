import "server-only";

import { z } from "zod";

import { buildEndpoints } from "@/git-provider/config";
import { createGitLabClient } from "@/git-provider/storage/gitlab/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort, ProviderRepository } from "@/git-provider/port";

const ProjectResponse = z.object({
  /** `group/subgroup/project` — GitLab nests, and `ProjectPath` accepts it. */
  path_with_namespace: z.string(),
  /**
   * **Nullable, where GitHub's never is.** A project with no commits has no
   * default branch and GitLab says so; GitHub instead reports the name a first
   * push would create. The port defines this field as "where a clone lands,
   * and what a proposal targets", so the two have to agree — and the honest
   * substitute is the name GitLab itself would use for that first branch.
   */
  default_branch: z.string().nullable(),
  /** `private`, `internal` or `public`. Only the last is not private to us. */
  visibility: z.string(),
});

/**
 * What GitLab creates on a first push when the project states nothing.
 *
 * Instance-configurable, and `main` on GitLab.com since 14.0. Wrong only for a
 * self-hosted instance that changed it AND an empty project, where the cost is
 * a clone landing on a branch that does not exist yet — which is the same thing
 * that happens when you clone any empty repository.
 */
const ASSUMED_FIRST_BRANCH = "main";

const DEVELOPER_ACCESS_LEVEL = 30;

const PROJECTS_PATH = `/projects?membership=true&min_access_level=${String(
  DEVELOPER_ACCESS_LEVEL,
)}&per_page=100&order_by=path&sort=asc`;

export function createGitLabPort(connection: GitProviderConnection): GitProviderPort {
  if (connection.credential.kind !== "active") {
    throw new Error("a port cannot be built on an expired credential");
  }

  const client = createGitLabClient({
    apiBaseUrl: buildEndpoints(connection.gitProvider, connection.host).apiBaseUrl,
    accessToken: connection.credential.accessToken,
  });

  const toRepository = (project: z.infer<typeof ProjectResponse>): ProviderRepository => ({
    repository: {
      gitProvider: connection.gitProvider,
      host: connection.host,
      projectPath: project.path_with_namespace,
    },
    defaultBranch: project.default_branch ?? ASSUMED_FIRST_BRANCH,
    isPrivate: project.visibility !== "public",
  });

  return {
    async listRepositories() {
      const projects = await client.fetchAllPages(
        PROJECTS_PATH,
        (body) => z.array(ProjectResponse).safeParse(body).data,
      );

      // **A rejected credential is not an empty account**, which is the lesson
      // the GitHub adapter learned in the field: `[]` renders as "you have not
      // chosen repositories yet", so a dead token sends somebody to redo a
      // consent step that was already correct.
      //
      // GitLab differs from GitHub in what to do about it, and the difference
      // is worth stating. GitHub Apps with expiring user tokens turned off
      // issue no refresh token, so reconnecting is the only remedy there.
      // GitLab's OAuth does refresh — `identity.ts` refreshes it — so a 401 here
      // means the refresh has already failed, and reconnecting is the remedy
      // for the same reason by a different route.
      if (projects.kind === "failed" && projects.httpStatusCode === 401) {
        return { kind: "unauthorized" };
      }
      if (projects.kind !== "ok") return { kind: "unavailable" };

      // No per-installation second pass, so no partial failure to preserve:
      // one call answers, or it does not. The GitHub adapter's "one
      // installation failing must not empty the list" has no analogue here.
      return { kind: "listed", repositories: projects.data.map(toRepository) };
    },
  };
}
