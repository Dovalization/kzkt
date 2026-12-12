import "server-only";

import { z } from "zod";

import { buildEndpoints } from "@/git-provider/config";
import { createGitLabClient } from "@/git-provider/storage/gitlab/client";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { GitProviderPort, ProviderRepository } from "@/git-provider/port";

/**
 * GitLab, as the port sees it.
 *
 * **Phase 43, and it is small because Phase 39.5 made it small.** The arc sized
 * this as a large slice — the arc's own table still says `L` — back
 * when `GitProviderPort` had eight methods and a second provider meant a second
 * implementation of reading files, listing trees, creating branches and writing
 * commits. 39.5 turned every one of those into something git already does over
 * a protocol identical on both providers, and Phase 29.5 recorded
 * the consequence at the time: _"there is one method and git answers the rest."_
 * Nobody re-sized the table. This is that one method.
 *
 * Parsed rather than asserted, and narrowly: GitLab's project object is larger
 * than GitHub's and this reads three fields, because every field taken is a
 * coupling to a schema that is not ours.
 */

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

/**
 * Projects the user could actually push to, which is the closest thing GitLab
 * has to an App installation.
 *
 * GitHub lists what the INSTALLATION grants, because an App may only touch
 * where it was installed. GitLab has no such object: the OAuth token carries
 * `write_repository` and what it can reach is decided by the user's own role.
 * So the equivalent question is "which projects does this person hold at least
 * Developer on", and `min_access_level=30` is how that is asked.
 *
 * The alternative, `membership=true` alone, includes projects held as Reporter
 * or Guest — rows that would list, and then fail on the first push. Listing a
 * repository somebody cannot write to is the same defect the GitHub adapter
 * avoids by not calling `GET /user/repos`.
 */
const DEVELOPER_ACCESS_LEVEL = 30;

const PROJECTS_PATH = `/projects?membership=true&min_access_level=${String(
  DEVELOPER_ACCESS_LEVEL,
)}&per_page=100&order_by=path&sort=asc`;

export function createGitLabPort(connection: GitProviderConnection): GitProviderPort {
  if (connection.credential.status !== "active") {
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
      // GitLab's OAuth does refresh — `identity.ts` renews it — so a 401 here
      // means the refresh has already failed, and reconnecting is the remedy
      // for the same reason by a different route.
      if (projects.outcome === "failed" && projects.httpStatusCode === 401) {
        return { kind: "unauthorized" };
      }
      if (projects.outcome !== "ok") return { kind: "unavailable" };

      // No per-installation second pass, so no partial failure to preserve:
      // one call answers, or it does not. The GitHub adapter's "one
      // installation failing must not empty the list" has no analogue here.
      return { kind: "listed", repositories: projects.data.map(toRepository) };
    },
  };
}
