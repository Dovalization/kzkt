import { sceneHref } from "@/app/scenes";
import { buttonVariants } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { List, ListRow, RowMeta, RowTitle } from "@/components/ui/list-row";
import { repositoryName, repositoryOwner } from "@/git-provider/repository";
import { cn } from "@/shared/utils/cn";

import type { GitProviderCapability } from "@/git-provider/identity";
import type { RepositoryListing, RepositorySnapshot } from "@/git-provider/port";

/**
 * What one connection can read, and what to do when the answer is nothing.
 *
 * **Three empty states, because nothing has three different causes** and each
 * sends somebody somewhere different. A GitHub connection that never installed
 * needs the second consent screen. A connection whose provider has no adapter
 * yet needs to wait for Phase 43. A connection that installed on zero
 * repositories needs to go back and pick some — and telling that person
 * "connected" full stop would be telling them they are done.
 *
 * A Server Component: it renders links and holds no state, so making it a
 * client one would ship JavaScript to draw a list.
 */

interface RepositoryListProps {
  repositories: RepositorySnapshot[];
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
  /** False for a provider whose adapter is not built. */
  isReadable: boolean;
  providerName: string;
}

export function RepositoryList({
  repositories,
  capability,
  listing,
  installUrl,
  isReadable,
  providerName,
}: RepositoryListProps) {
  if (!isReadable) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        Reading {providerName} repositories is not built yet. The connection is fine — nothing here
        can use it.
      </p>
    );
  }

  /*
   * A rejected credential is answered FIRST, and with a different remedy.
   *
   * It used to fall through to the message below, which tells somebody to grant
   * repository access — a step they may already have completed perfectly, and
   * one that cannot help when the token itself is dead. A GitHub App with
   * expiring user tokens turned off issues no refresh token, so nothing renews
   * in the background either: signing in again is the whole of the fix, and the
   * page has to say so rather than send them to the wrong screen.
   */
  if (listing === "unauthorized") {
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {providerName} rejected this connection, so KZKT cannot read anything with it. Signing in
          again replaces it — granting repository access will not help while the connection itself
          is refused.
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
        {providerName} could not be reached just now, so this list is not what it holds. Nothing is
        wrong with the connection — try again in a moment.
      </p>
    );
  }

  if (repositories.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {capability === "repos"
            ? `Connected to ${providerName}, and no repositories came back.`
            : `Connected to ${providerName}. Choosing which repositories KZKT may read is a separate step — it is the second consent screen, and it has not happened yet.`}
        </p>
        {installUrl && (
          // A plain anchor rather than `Link`: this leaves the app entirely,
          // and prefetching somebody's provider is not a thing to do quietly.
          <a href={installUrl} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            Choose repositories on {providerName}
          </a>
        )}
      </div>
    );
  }

  return (
    <List>
      {/*
        No `secondary` here, and that is the shape working rather than an
        omission: a repository's full path IS its title, so a second line would
        repeat it under itself. `list-row.tsx` has the argument.
      */}
      {repositories.map((summary) => (
        <ListRow
          key={`${summary.repository.host}/${summary.repository.projectPath}`}
          href={sceneHref.repository(summary.repository.host, summary.repository.projectPath)}
          icon={<GitProviderMark gitProvider={summary.repository.gitProvider} className="size-4" />}
          title={
            <RowTitle>
              <span className="text-muted-foreground">{repositoryOwner(summary.repository)}/</span>
              {repositoryName(summary.repository)}
            </RowTitle>
          }
          badges={
            summary.isPrivate ? (
              <span className="text-sm text-muted-foreground-subtle">Private</span>
            ) : undefined
          }
          meta={<RowMeta>{summary.defaultBranch}</RowMeta>}
        />
      ))}
    </List>
  );
}
