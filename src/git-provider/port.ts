import type { Repository } from "@/git-provider/repository";

/**
 * What KZKT asks of a Git provider, and nothing more.
 *
 * **One method, because git answers everything else.** This file declared eight
 * and carried the types for a read/write API on top of them — a tree listing, a
 * conditional file read, a commit request built from a parent sha. Phase 39.5
 * made the working copy a real clone, so every one of those became something
 * git already does over a protocol that is identical on GitHub and GitLab, and
 * `workspace/storage/remote.ts` is where they live now.
 *
 * The test for anything proposed here is that question — **can git answer it?**
 * If yes, putting it on the port means writing it twice, once per provider.
 * `listRepositories` survives because which repositories an installation grants
 * is not a git concept, and no amount of cloning will answer it.
 *
 * `docs/MILESTONE-39.5.md`
 */

/** A repository the caller may read, as the provider describes it. */
export interface RepositorySnapshot {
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
  | { kind: "listed"; repositories: RepositorySnapshot[] }
  /** The credential was rejected. Reconnecting is the only thing that helps. */
  | { kind: "unauthorized" }
  /** The provider could not answer — rate limit, outage, a bad gateway. */
  | { kind: "unavailable" };

export interface GitProviderPort {
  /** Everything the credential can reach. Paginated by the adapter, not here. */
  listRepositories(): Promise<RepositoryListing>;
}
