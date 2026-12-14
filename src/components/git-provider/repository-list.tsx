import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import type { GitProviderCapability } from "@/git-provider/identity";
import type { ProviderRepository, RepositoryListing } from "@/git-provider/port";
import type { LocalStore } from "@/workspace/local-store";

interface RepositoryListProps {
  /** Whose browser to check for a working copy of each of these. */
  store: LocalStore;
  repositories: ProviderRepository[];
  capability: GitProviderCapability;
  /**
   * Whether the provider could answer at all.
   *
   * Separate from `capability`, which describes what a WORKING credential can
   * reach. A rejected one reaches nothing and that is not the same fact.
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
