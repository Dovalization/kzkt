import { z } from "zod";

import { GitProvider, GitProviderHost } from "@/git-provider/identity";

const isControlCharacter = (character: string): boolean => {
  const code = character.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
};

/** Each part is a name: not empty, not `.` or `..`, with no backslash and no control character. */
const isNamedPart = (part: string): boolean =>
  part !== "" &&
  part !== "." &&
  part !== ".." &&
  !part.includes("\\") &&
  ![...part].some(isControlCharacter);

/** A path whose every part names something, so that it stays inside the folder it is read under. */
export const isNamedPath = (path: string): boolean => path.split("/").every(isNamedPart);

/** One segment of an address that names one part: a name, and no slash inside it. */
export const isNamedSegment = (segment: string): boolean =>
  !segment.includes("/") && isNamedPart(segment);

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
      )
      .refine(isNamedPath, "A part of a project path is a name, not `.` or `..`"),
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
 * Next 16 hands a page its catch-all segments still percent-encoded (`localhost%3A4010`) and
 * hands `generateMetadata` the same segments decoded. A `%` that starts no escape is refused.
 */
export const decodeAddressSegments = (segments: readonly string[]): string[] | undefined => {
  try {
    return segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return undefined;
  }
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
  // a different page from the one that was asked for. A segment decoded from an
  // escaped slash is two parts, and each part is read.
  const designName = designSegments.join("/");
  if (designSegments.length === 0 || !isNamedPath(designName)) return undefined;

  return { kind: "design", host: host.data, projectPath: projectPath.data, designName };
};
