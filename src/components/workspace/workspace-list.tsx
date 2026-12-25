"use client";

import { useState } from "react";
import Link from "next/link";

import { toDesignPath } from "kzkt/design/format/discover";
import { ArrowUp, FileDown, GitBranch, HardDrive, Trash } from "lucide-react";

import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { DesignIcon } from "@/components/ui/icons";
import { ListRow, RowMeta } from "@/components/ui/list-row";
import { Noted } from "@/components/ui/noted";
import { useDesignHref } from "@/components/workspace/design-href";
import { useRemovalLook } from "@/components/workspace/use-removal-look";
import { readFile } from "@/workspace/storage/working-tree";

import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

interface RepositoryRowProps {
  /** Passed down for the address and the remembered branch on each design's link. */
  store: LocalStore;
  repository: WorkspaceRepository;
  /** Where the row's name goes, for a list that has somewhere to send it. */
  href?: string;
  /**
   * Absent where removal does not belong.
   *
   * The recent section shows the same rows as a shortcut to where somebody was;
   * offering to delete a repository from a shortcut is a different act from
   * managing what this browser holds, and it has a typed-name dialog behind it
   * in the one place that IS that.
   */
  onForget?: (id: string) => void;
  isRemoving?: boolean;
}

interface ForgetRepositoryProps {
  store: LocalStore;
  repository: WorkspaceRepository;
  onForget: (id: string) => void;
  /** Its removal waits for another tab, or runs. */
  isRemoving: boolean;
}

interface DesignLinkProps {
  repository: WorkspaceRepository;
  design: string;
  /** Needed for the address and to read the remembered branch, which both stores key by account. */
  store: LocalStore;
}

interface DesignExportProps {
  repository: WorkspaceRepository;
  design: string;
  /** Needed for the address and to read the remembered branch, which both stores key by account. */
  store: LocalStore;
}

/**
 * One repository: what it is called, where it goes, and what is only here.
 *
 * The marks are the status bar's, deliberately — `main*` and `↑2` mean the same
 * things in both places, and a user who has learned them once should not have
 * to learn a second vocabulary for the same facts.
 */
export function RepositoryRow({
  repository,
  onForget,
  isRemoving = false,
  store,
  href,
}: RepositoryRowProps) {
  const { designs, branch, changedFileCount, commitsAhead, origin, isReadable } = repository;
  const { name } = repository.repository;

  return (
    <ListRow
      icon={
        origin ? (
          <GitProviderMark gitProvider={origin.gitProvider} className="size-4" />
        ) : (
          <HardDrive aria-hidden className="size-4" />
        )
      }
      title={
        /*
          A link on the TITLE rather than on the row, and the row's own `href`
          stays empty — a row whose second line is a set of design links cannot
          also be one link, because the outer one would swallow them. Where
          there is nothing inside to click, `repository-list.tsx` links the whole
          row instead.
        */
        href === undefined ? (
          <span className="truncate font-mono text-sm">{name}</span>
        ) : (
          <Link
            href={href}
            className="truncate font-mono text-sm underline-offset-4 hover:underline"
          >
            {name}
          </Link>
        )
      }
      badges={
        <>
          {commitsAhead > 0 && (
            <span className="flex items-center gap-1 font-mono text-sm text-muted-foreground">
              <ArrowUp aria-hidden className="size-3.5" />
              {commitsAhead}
            </span>
          )}

          {origin === undefined && isReadable && (
            <Noted
              note="Nothing outside this browser has a copy of this."
              className="flex items-center gap-1.5 text-sm text-muted-foreground"
            >
              <HardDrive aria-hidden className="size-3.5" />
              No remote
            </Noted>
          )}
        </>
      }
      secondary={
        !isReadable ? (
          <span className="text-sm text-muted-foreground">Sealed with an earlier key</span>
        ) : designs.length === 0 ? (
          <span className="text-sm text-muted-foreground">No designs in the working tree.</span>
        ) : (
          // The designs are LINKS, which is why this row has no `href` of its
          // own: a row that navigated as a whole would swallow the clicks that
          // are the most useful thing on this page.
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {designs.map((design) => (
              <span key={design} className="flex items-center gap-0.5">
                <DesignLink repository={repository} design={design} store={store} />
                <DesignExport repository={repository} design={design} store={store} />
              </span>
            ))}
          </span>
        )
      }
      meta={
        branch !== undefined ? (
          <RowMeta>
            <GitBranch aria-hidden className="size-3.5" />
            {branch}
            {changedFileCount > 0 && "*"}
          </RowMeta>
        ) : undefined
      }
      action={
        onForget ? (
          <ForgetRepository
            store={store}
            repository={repository}
            onForget={onForget}
            isRemoving={isRemoving}
          />
        ) : undefined
      }
    />
  );
}

/**
 * A design, linked back to the canvas it opens on.
 *
 * **Two routes.** A repository with a remote opens through `repositoryDesign`,
 * and one with none opens through `localDesign`.
 */
export function DesignLink({ repository, design, store }: DesignLinkProps) {
  const href = useDesignHref(repository, design, store);

  return (
    // The mark rather than a bare slug: these sit under a repository's name in a
    // row that also carries a branch and a count, and a line of blue words gave
    // no clue what kind of thing they were. The same icon the repository page
    // puts beside a design, so it means the same thing in both places.
    <Link
      href={href}
      className="flex items-center gap-1.5 font-mono text-sm text-primary underline-offset-4 hover:underline"
    >
      <DesignIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      {design}
    </Link>
  );
}

/**
 * A design's file, to copy or to download, without opening the design.
 *
 * Read from this browser's working copy when the dialog opens, so it hands over the file as it
 * sits here, with any work not yet committed.
 */
export function DesignExport({ repository, design, store }: DesignExportProps) {
  const designPath = toDesignPath(design);
  const fileName = designPath.split("/").pop() ?? designPath;
  const readText = () => readFile(store.workspaceId, repository.repository.id, designPath);
  const trigger = (
    <Button variant="ghost" size="icon-xs" aria-label={`Export ${design}`}>
      <FileDown aria-hidden />
    </Button>
  );

  return <ExportDesignDialog fileName={fileName} readText={readText} trigger={trigger} />;
}

export function ForgetRepository({
  store,
  repository,
  onForget,
  isRemoving,
}: ForgetRepositoryProps) {
  const { designs, origin, commitsAhead, changedFileCount } = repository;
  const { id, name } = repository.repository;
  const [isOpen, setIsOpen] = useState(false);
  const [look, clearLook] = useRemovalLook({
    workspaceId: store.workspaceId,
    repository,
    isAsked: isOpen,
  });
  const handleOpenChange = (nextIsOpen: boolean) => {
    if (nextIsOpen) clearLook();
    setIsOpen(nextIsOpen);
  };

  const isListedAsOnlyCopy = origin === undefined || commitsAhead > 0 || changedFileCount > 0;
  const isOnlyCopy = look?.isOnlyCopy ?? isListedAsOnlyCopy;

  if (isRemoving) {
    return (
      <span className="flex h-6 items-center text-xs whitespace-nowrap text-muted-foreground">
        Removing…
      </span>
    );
  }

  return (
    <DestructiveDialog
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${name} from this browser`}>
          <Trash aria-hidden />
        </Button>
      }
      title="Remove this from this browser?"
      subject={{
        icon: <HardDrive aria-hidden className="size-7" />,
        name,
        meta: `${designs.length === 1 ? "1 design" : `${designs.length.toString()} designs`}${
          origin === undefined ? " · no remote" : ""
        }`,
      }}
      warning={
        isOnlyCopy
          ? "This browser holds the only copy of some of this. Nothing else has it."
          : "This removes the clone only."
      }
      blocker={look?.blocker}
      isReady={look !== undefined}
      consequences={
        isOnlyCopy
          ? "Anything not pushed goes with it — there is nothing to restore it from. Publish it or download a backup first if you want to keep it."
          : "The repository stays where it is. Opening a design from it makes a new clone."
      }
      {...(isOnlyCopy ? { confirmPhrase: name } : {})}
      confirmLabel="Remove"
      pendingLabel="Removing…"
      onOpenChange={handleOpenChange}
      onConfirm={() => {
        onForget(id);
      }}
    />
  );
}
