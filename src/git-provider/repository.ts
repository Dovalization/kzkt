import { z } from "zod";

import { GitProvider, GitProviderHost } from "@/git-provider/identity";

/**
 * A repository, as a value.
 *
 * **Three parts, not two.** A repository is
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
 * a URL spells the parts out instead — `buildDesignAddressSegments` below, and the
 * route that consumes it. Same shape as `buildConnectionKey`, deliberately: two
 * identifiers in one system that read differently are two things to learn.
 */
export const buildRepositoryKey = (repository: Repository): string =>
  `${repository.gitProvider}:${repository.host}:${repository.projectPath}`;

/** Where a human goes to see it. Not an API URL — see `config.ts` for those. */
export const buildRepositoryUrl = (repository: Repository): string =>
  `https://${repository.host}/${repository.projectPath}`;

/**
 * The last segment, which is what a list shows.
 *
 * Non-null asserted through a fallback rather than a `!`: `ProjectPath`
 * guarantees at least two segments, so the fallback is unreachable — and
 * writing it costs one line where proving it to the compiler costs an
 * assertion this codebase does not use.
 */
export const getRepositoryName = (repository: Repository): string =>
  repository.projectPath.split("/").at(-1) ?? repository.projectPath;

/** The path with the last segment removed — the owner, or the group chain. */
export const getRepositoryOwner = (repository: Repository): string =>
  repository.projectPath.split("/").slice(0, -1).join("/");

/**
 * The segment that separates a repository's path from what is inside it.
 *
 * **GitLab's, rather than one invented here.** `gitlab.com/group/project/-/blob/main/file`
 * puts `/-/` at exactly this boundary and for exactly this reason: a project
 * path nests arbitrarily, so a reader — human or router — needs a mark saying
 * where it stopped. Borrowing the convention means the audience has read it
 * before.
 *
 * The cost is GitLab's too: a repository whose last segment is literally `-`
 * cannot be addressed, because the FIRST `-` wins. GitLab reserves the name for
 * that reason and this does the same by consequence.
 */
export const ADDRESS_SEPARATOR = "-";

/**
 * Where a design lives, at one of three depths, as a union.
 *
 * ```
 * github.com                                  a host
 * github.com/acme/designs                     a repository
 * github.com/Dovalization/repo/-/systems/checkout   a design
 * ```
 *
 * **A union rather than optional fields**, because two of the four
 * combinations are nonsense — a design with no repository, a project path with
 * no host — and a shape that cannot express them needs no test proving it
 * rejects them.
 *
 * The provider is absent at every depth: it is derivable from the host, and
 * `github/github.com` was one fact written as two segments. Resolving it is
 * `findConnectionByHost`'s job, which is also where an unknown host becomes a 404.
 */
export type DesignAddress =
  | { kind: "host"; host: string }
  | { kind: "repository"; host: string; projectPath: string }
  | { kind: "design"; host: string; projectPath: string; designName: string };

/**
 * The inverse of `parseDesignAddress`, in segments rather than a string.
 *
 * Segments rather than a joined path so the two are EXACT inverses and a test
 * can say so. Percent-encoding belongs to whoever builds the URL — `sceneHref`
 * — because a parser is handed segments Next has already decoded, and a pair
 * that encodes on one side and not the other cannot be round-tripped.
 */
export const buildDesignAddressSegments = (address: DesignAddress): string[] => {
  if (address.kind === "host") return [address.host];
  const repository = [address.host, ...address.projectPath.split("/")];
  if (address.kind === "repository") return repository;
  return [...repository, ADDRESS_SEPARATOR, ...address.designName.split("/")];
};

/**
 * Path segments back into an address, or nothing.
 *
 * **Nothing rather than a guess**, which is the whole point of it being a
 * function with a test. A mis-split produces a plausible repository that is not
 * the one asked for, and the user has no way to tell — where a refusal
 * becomes the 404 every unreachable repository already gets.
 *
 * `ProjectPath` and `GitProviderHost` do the validating, so this agrees with
 * the rest of the codebase about what those are rather than holding a second
 * opinion.
 */
export const parseDesignAddress = (segments: readonly string[]): DesignAddress | undefined => {
  const [rawHost, ...rest] = segments;
  const host = GitProviderHost.safeParse(rawHost);
  if (!host.success) return undefined;

  if (rest.length === 0) return { kind: "host", host: host.data };

  const separator = rest.indexOf(ADDRESS_SEPARATOR);
  const pathSegments = separator === -1 ? rest : rest.slice(0, separator);
  const designSegments = separator === -1 ? [] : rest.slice(separator + 1);

  const projectPath = ProjectPath.safeParse(pathSegments.join("/"));
  if (!projectPath.success) return undefined;

  if (separator === -1) {
    return { kind: "repository", host: host.data, projectPath: projectPath.data };
  }

  // A separator with nothing after it addresses no design, and is a truncated
  // URL rather than the repository — answering with the repository would open
  // a different page from the one that was asked for.
  if (designSegments.length === 0 || designSegments.some((segment) => segment.length === 0)) {
    return undefined;
  }

  return {
    kind: "design",
    host: host.data,
    projectPath: projectPath.data,
    designName: designSegments.join("/"),
  };
};
