import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import type { GitProviderCapability } from "@/git-provider/identity";
import type { ProviderRepository, RepositoryListing } from "@/git-provider/port";
import type { LocalStore } from "@/workspace/local-store";

/**
 * What one connection can read, and what to do when the answer is nothing.
 *
 * **Three empty states, because nothing has three different causes** and each
 * sends somebody somewhere different. A GitHub connection that never installed
 * needs the second consent screen. A rejected credential needs signing in
 * again. A connection that installed on zero repositories needs to go back and
 * pick some — and telling that person "connected" full stop would be telling
 * them they are done.
 *
 * **A fourth went at Phase 43, and it had been answering for two situations.**
 * `isReadable` meant "this provider has an adapter", which was false for
 * GitLab and ALSO false for any connection whose credential had expired —
 * because both arrived here as an absent port. It was checked first, so a
 * GitHub user whose token died was told that reading GitHub repositories was
 * not built yet. Every provider has an adapter now, so the flag has one
 * meaning left, and that meaning already had a better sentence below.
 *
 * A Server Component: it renders links and holds no state, so making it a
 * client one would ship JavaScript to draw a list.
 */

interface RepositoryListProps {
  /** Whose browser to check for a working copy of each of these. */
  store: LocalStore;
  repositories: ProviderRepository[];
  capability: GitProviderCapability;
  /**
   * Whether the provider could answer at all.
   *
   * Separate from `capability`, which describes what a WORKING credential can
   * reach. A rejected one reaches nothing and that is not the same fact — until
   * 2026-08-25 both arrived as an empty list, so a dead token was reported as
   * an ungranted installation and the remedy on offer could not work.
   */
  listing: RepositoryListing["kind"];
  /** Absent when there is nothing to install — GitLab, or an OAuth App. */
  installUrl: string | undefined;
  gitProviderName: string;
}

export function RepositoryList({
  store,
  repositories,
  capability,
  listing,
  installUrl,
  gitProviderName,
}: RepositoryListProps) {
  /*
   * A rejected credential is answered FIRST, and with a different remedy.
   *
   * It used to fall through to the message below, which tells somebody to grant
   * repository access — a step they may already have completed perfectly, and
   * one that cannot help when the token itself is dead. A GitHub App with
   * expiring user tokens turned off issues no refresh token, so nothing refreshes
   * in the background either: signing in again is the whole of the fix, and the
   * page has to say so rather than send them to the wrong screen.
   */
  if (listing === "unauthorized") {
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {gitProviderName} rejected this connection, so KZKT cannot read anything with it. Signing
          in again replaces it — granting repository access will not help while the connection
          itself is refused.
        </p>
        <a href="/sign-in" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          Sign in again
        </a>
      </div>
    );
  }

  if (listing === "unavailable") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        {gitProviderName} could not be reached just now, so this list is not what it holds. Nothing
        is wrong with the connection — try again in a moment.
      </p>
    );
  }

  if (repositories.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {capability === "repositories"
            ? `Connected to ${gitProviderName}, and no repositories came back.`
            : `Connected to ${gitProviderName}. Choosing which repositories KZKT may read is a separate step — it is the second consent screen, and it has not happened yet.`}
        </p>
        {installUrl && (
          // A plain anchor rather than `Link`: this leaves the app entirely,
          // and prefetching somebody's provider is not a thing to do quietly.
          <a href={installUrl} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            Choose repositories on {gitProviderName}
          </a>
        )}
      </div>
    );
  }

  /*
    The rows are a Client Component because the local half of each one is in
    IndexedDB. Everything above this line is still server-rendered: the three
    empty states need no browser and each sends somebody somewhere different.
  */
  return <RemoteRepositoryRows store={store} repositories={repositories} />;
}
