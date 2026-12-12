"use client";

import { useEffect, useState } from "react";

import { sceneHref } from "@/app/scenes";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { List, ListRow, RowMeta, RowTitle } from "@/components/ui/list-row";
import { RepositoryRow } from "@/components/workspace/workspace-list";
import { getRepositoryName, getRepositoryOwner } from "@/git-provider/repository";
import { toRepositoryId } from "@/workspace/repository";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories, removeRepository } from "@/workspace/storage/workspace";

import type { RepositorySnapshot } from "@/git-provider/port";
import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * A host's repositories, saying which ones this browser already holds.
 *
 * **The join exists because browsing clones.** Since Phase 39.5, looking at a
 * repository fetches it — so "the repositories on github.com" and "the
 * repositories in this browser" stopped being different sets and started being
 * the same one, listed twice on the same page. One list, with the local facts
 * on the rows that have them, is the version where a repository appears once.
 *
 * **No cache and nothing to invalidate**, which is what keeps this clear of the
 * merged listing Phase 30 rejected. That one needed an index of
 * every host's repositories and webhooks to keep it true. This is a join on an
 * id between a list the server just fetched and a directory listing from the
 * disk under this tab, both read fresh on every render.
 */

interface RemoteRepositoryRowsProps {
  store: LocalStore;
  repositories: RepositorySnapshot[];
}

export function RemoteRepositoryRows({ store, repositories }: RemoteRepositoryRowsProps) {
  const { workspaceId } = store;
  const [held, setHeld] = useState<Map<string, WorkspaceRepository>>(new Map());

  useEffect(() => {
    const mounted = { isCurrent: true };

    void readRepositories(workspaceId)
      .then((found) => {
        if (mounted.isCurrent) setHeld(new Map(found.map((each) => [each.repository.id, each])));
      })
      .catch(() => {
        // A workspace that will not open means nothing is held, which renders
        // the plain rows. The remote half of this list is unaffected by it.
        if (mounted.isCurrent) setHeld(new Map());
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId]);

  const forget = (id: string) => {
    void removeRepository(workspaceId, id).then((isGone) => {
      if (!isGone) return;
      removeRecentDesigns(workspaceId, id);
      setHeld((current) => new Map([...current].filter(([each]) => each !== id)));
    });
  };

  return (
    <List>
      {repositories.map((summary) => {
        const local = held.get(toRepositoryId(summary.repository));
        const href = sceneHref.repository(summary.repository.host, summary.repository.projectPath);

        // Held: the same row the workspace list renders, so the branch, the
        // unpushed count and the designs read identically in both places.
        if (local) {
          return (
            <RepositoryRow
              key={summary.repository.projectPath}
              repository={local}
              store={store}
              onForget={forget}
              href={href}
            />
          );
        }

        // Not here yet: nothing local to say, and nothing inside to click, so
        // the whole row is the link.
        return (
          <ListRow
            key={summary.repository.projectPath}
            href={href}
            icon={
              <GitProviderMark gitProvider={summary.repository.gitProvider} className="size-4" />
            }
            title={
              <RowTitle isAddress>
                <span className="text-muted-foreground">
                  {getRepositoryOwner(summary.repository)}/
                </span>
                {getRepositoryName(summary.repository)}
              </RowTitle>
            }
            badges={
              summary.isPrivate ? (
                <span className="text-sm text-muted-foreground-subtle">Private</span>
              ) : undefined
            }
            meta={<RowMeta>{summary.defaultBranch}</RowMeta>}
          />
        );
      })}
    </List>
  );
}
