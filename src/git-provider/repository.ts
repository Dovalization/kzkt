import { z } from "zod";

import { GitProvider, GitProviderHost } from "@/git-provider/identity";

/**
 * A repository, as a value.
 *
 * **Three parts, not two.** `docs/GIT-NATIVE.md` says a repository is
 * `{ gitProvider, projectPath }` rather than `{ owner, repo }`, because GitLab
 * projects nest arbitrarily deep and a two-part identifier is a GitHub
 * assumption. Phase 29.5 adds the third: **no provider host is a constant.**
 * GitHub Enterprise Server and self-managed GitLab are the norm for the
 * customer this is built for, so a repository that does not say which server it
 * is on is a repository that only works on the hosted one.
 *
 * `projectPath` is the whole path after the host — `octocat/hello-world`, or
 * `acme/platform/infra/topology` on a GitLab that nests. Never split into owner
 * and name, because on one of the two providers that split is a lie.
 */

/**
 * Slashes are the separator, so a segment cannot contain one, and the string
 * cannot start or end with one. Beyond that this is deliberately lax: a
 * provider's own rules for what a project may be called are the provider's, and
 * guessing at them here would refuse a repository that exists.
 */
export const ProjectPath = z
  .string()
  .trim()
  .pipe(
    z
      .string()
      .regex(
        /^[^/\s]+(?:\/[^/\s]+)+$/,
        "A project path is two or more slash-separated segments, with no leading or trailing slash",
      ),
  );

export const Repository = z.object({
  gitProvider: GitProvider,
  host: GitProviderHost,
  projectPath: ProjectPath,
});
export type Repository = z.infer<typeof Repository>;

/**
 * One string for a set key or a cache key, and never for a URL.
 *
 * A colon is safe here and would need escaping in a path segment, which is why
 * the routes spell the three parts out instead — see
 * `src/app/repositories/`. Same shape as `connectionKey`, deliberately: two
 * identifiers in one system that read differently are two things to learn.
 */
export const repositoryKey = (repository: Repository): string =>
  `${repository.gitProvider}:${repository.host}:${repository.projectPath}`;

/** Where a human goes to see it. Not an API URL — see `config.ts` for those. */
export const repositoryUrl = (repository: Repository): string =>
  `https://${repository.host}/${repository.projectPath}`;

/**
 * The last segment, which is what a list shows.
 *
 * Non-null asserted through a fallback rather than a `!`: `ProjectPath`
 * guarantees at least two segments, so the fallback is unreachable — and
 * writing it costs one line where proving it to the compiler costs an
 * assertion this codebase does not use.
 */
export const repositoryName = (repository: Repository): string =>
  repository.projectPath.split("/").at(-1) ?? repository.projectPath;

/** The path with the last segment removed — the owner, or the group chain. */
export const repositoryOwner = (repository: Repository): string =>
  repository.projectPath.split("/").slice(0, -1).join("/");
