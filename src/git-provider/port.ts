import type { Repository } from "@/git-provider/repository";

/** A repository the caller may read, as the provider describes it. */
export interface ProviderRepository {
  repository: Repository;
  /** Where a clone lands, and what a proposal targets. */
  defaultBranch: string;
  isPrivate: boolean;
}

/**
 * What asking a provider for its repositories answered.
 *
 * **Three states because the app had one, and the missing two cost a session.**
 * `listRepositories` returned a bare array and turned every failure into `[]`,
 * so a rejected credential was indistinguishable from an installation that
 * grants nothing — and the page renders the second as "choosing which
 * repositories KZKT may read has not happened yet". A dead token therefore told
 * somebody to redo a consent step they had already completed correctly, and no
 * amount of redoing it could help.
 *
 * `listed` with an empty array is still a real answer and still means what it
 * meant: connected, nothing granted.
 */
export type RepositoryListing =
  | { kind: "listed"; repositories: ProviderRepository[] }
  /** The credential was rejected. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized" }
  /** The provider could not answer — rate limit, outage, a bad gateway. */
  | { kind: "unavailable" };

export interface GitProviderPort {
  /** Everything the credential can reach. Paginated by the adapter, not here. */
  listRepositories(): Promise<RepositoryListing>;
}
