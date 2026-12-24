"use client";

import { useEffect, useState } from "react";

import { sceneHref } from "@/app/scenes";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { List, ListRow, RowMeta, RowTitle } from "@/components/ui/list-row";
import { showFailure } from "@/components/workspace/show-failure";
import { RepositoryRow } from "@/components/workspace/workspace-list";
import { getRepositoryName, getRepositoryOwner } from "@/git-provider/repository";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { toRepositoryId } from "@/workspace/repository";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories, removeRepository } from "@/workspace/storage/workspace";

import type { ProviderRepository } from "@/git-provider/port";
import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

interface RemoteRepositoryRowsProps {
  store: LocalStore;
  repositories: ProviderRepository[];
}

export function RemoteRepositoryRows({ store, repositories }: RemoteRepositoryRowsProps) {
  const { workspaceId } = store;
  /** By the address, because a clone can be in an older folder. */
  const [held, setHeld] = useState<Map<string, WorkspaceRepository>>(new Map());

  useEffect(() => {
    const mounted = { isCurrent: true };

    void readRepositories(workspaceId)
      .then((found) => {
        const clones = found.flatMap((each) =>
          each.origin === undefined ? [] : [[toRepositoryId(each.origin), each] as const],
        );
        if (mounted.isCurrent) setHeld(new Map(clones));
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
    void removeRepository(workspaceId, id)
      .then((isGone) => {
        if (!isGone) throw new AppFailure("storage-failed");
        removeRecentDesigns(workspaceId, id);
        setHeld((current) => new Map([...current].filter(([, each]) => each.repository.id !== id)));
      })
      .catch((error: unknown) => {
        showFailure({ title: "Could not remove the repository", error: readCaughtError(error) });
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
                <span className="text-xs text-muted-foreground-subtle">Private</span>
              ) : undefined
            }
            meta={<RowMeta>{summary.defaultBranch}</RowMeta>}
          />
        );
      })}
    </List>
  );
}
