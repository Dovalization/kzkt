"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { toDesignPath } from "kzkt/design/format/discover";
import { ArrowUp, FileDown, GitBranch, HardDrive, Trash2 } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowMeta } from "@/components/ui/list-row";
import { PageSection } from "@/components/ui/page-shell";
import { WorkspaceListSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { useDesignHref } from "@/components/workspace/design-href";
import { TEXT_TONE } from "@/shared/lib/colours";
import { toStoreTitle } from "@/workspace/local-store";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import { readFile } from "@/workspace/storage/working-tree";
import { readRepositories, removeRepository } from "@/workspace/storage/workspace";
import { subscribeToWorkspaceChanged } from "@/workspace/storage/workspace-changed";

import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * What this browser is holding, and how much of it is only here.
 *
 * **The one surface that answers a question nothing else can.** A design's own
 * status bar says where THAT design stands; this says it for every repository
 * at once, including the ones nobody has open — which is the case the risk
 * actually lives in. A browser can clear its storage, and work that is only
 * here goes with it. Phase 33
 *
 * **A client component, and it has to be.** The answer is in IndexedDB, so no
 * server render can produce it: the list arrives after mount. That is the shape
 * Phase 35 makes ordinary when designs leave Postgres — this is the first place
 * it is true.
 *
 * It reads no provider API at all, which is what makes it a different thing
 * from `/repositories`. That one asks GitHub what exists; this one asks the
 * disk. Phase 30 declined merging them, and the reason stands:
 * a merged list needs an index cache and the webhooks to invalidate it.
 */

/** What the read produced, or that it has not finished. */
type Listing =
  { kind: "reading" } | { kind: "read"; repositories: WorkspaceRepository[] } | { kind: "failed" };

interface WorkspaceListProps {
  /** One per signed-in person, so two accounts never share a disk. */
  store: LocalStore;
  /** What the section says when the store holds nothing. Absent, an empty store shows no section. */
  emptyText?: string;
}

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
}

interface ForgetRepositoryProps {
  repository: WorkspaceRepository;
  onForget: (id: string) => void;
}

interface DesignLinkProps {
  repository: WorkspaceRepository;
  design: string;
  /** Needed for the address and to read the remembered branch, which both stores key by account. */
  store: LocalStore;
}

export function WorkspaceList({ store, emptyText }: WorkspaceListProps) {
  const { workspaceId } = store;
  const title = toStoreTitle(store);
  const storeHref = sceneHref.localStore(store.addressSegment);
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    // A const-owned flag rather than a rebind: the read is async and the
    // component can unmount before it lands, and setting state after that is
    // a warning at best and a leak at worst.
    const mounted = { isCurrent: true };
    const read = () => {
      void readRepositories(workspaceId)
        .then((repositories) => ({ kind: "read" as const, repositories }))
        .catch(() => ({ kind: "failed" as const }))
        .then((next) => {
          if (mounted.isCurrent) setListing(next);
        });
    };

    read();
    const unsubscribe = subscribeToWorkspaceChanged(read);
    return () => {
      mounted.isCurrent = false;
      unsubscribe();
    };
  }, [workspaceId]);

  if (listing.kind === "reading") {
    return (
      <PageSection title={title} href={storeHref}>
        <WorkspaceListSkeleton label="Reading this browser’s storage" />
      </PageSection>
    );
  }

  if (listing.kind === "failed") {
    return (
      <PageSection title={title} href={storeHref}>
        <p role="alert" className="py-6 text-sm leading-relaxed text-destructive">
          This browser could not read its designs.
        </p>
      </PageSection>
    );
  }

  const forget = (id: string) => {
    void removeRepository(workspaceId, id)
      .then((isGone) => {
        // A removal that did nothing used to look exactly like one that
        // worked — the list filtered optimistically and a reload put the row
        // back. `removeRepository` answers now, so this can tell them apart.
        if (!isGone) {
          toast.add({ title: "That could not be removed", type: "error" });
          return;
        }

        // Its history goes with it: a repository that has left this browser is
        // not somewhere anybody was recently, and leaving the entry would put a
        // dead row at the top of the page.
        removeRecentDesigns(workspaceId, id);

        setListing({
          kind: "read",
          repositories: listing.repositories.filter((each) => each.repository.id !== id),
        });
        toast.add({
          title: "Removed from this browser",
          description: "Anything in it that was never pushed is gone with it.",
        });
      })
      .catch(() => {
        toast.add({ title: "That could not be removed", type: "error" });
      });
  };

  /*
    **Only the ones with nowhere else to be.** Every repository with a remote is
    listed under its host now, enriched with exactly these facts — so showing
    them here too was the same row twice on one page, which is what the join
    was for. What is left is the case nothing else covers: a repository that
    exists in this browser and on no server, which is also the only kind whose
    removal is irreversible.
  */
  const local = listing.repositories.filter((each) => each.origin === undefined);
  if (local.length === 0 && emptyText === undefined) return null;
  if (local.length === 0) {
    return (
      <PageSection title={title} href={storeHref}>
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">{emptyText}</p>
      </PageSection>
    );
  }

  /*
    **A place, listed beside the other places.** This was "Local only", which
    named a technical property — the absence of a remote — and read as a filter
    rather than somewhere things are. The sections on this page are locations
    now: `github.com`, `gitlab.com`, and the browser you are sitting in front
    of. A repository with a remote appears under its host and nowhere else,
    which is what the join is for.

    It renders nothing at all when there is none, because a heading over an
    empty rule promises a place that does not exist yet. Making a design is on
    the page's own heading, where it does not depend on this.
  */
  return (
    <PageSection title={title} href={storeHref}>
      <List>
        {local.map((each) => (
          <RepositoryRow
            key={each.repository.id}
            repository={each}
            onForget={forget}
            store={store}
          />
        ))}
      </List>
    </PageSection>
  );
}

/**
 * One repository: what it is called, where it goes, and what is only here.
 *
 * The marks are the status bar's, deliberately — `main*` and `↑2` mean the same
 * things in both places, and a user who has learned them once should not have
 * to learn a second vocabulary for the same facts.
 */
export function RepositoryRow({ repository, onForget, store, href }: RepositoryRowProps) {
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
            <span className={`flex items-center gap-1 font-mono text-sm ${TEXT_TONE.warning}`}>
              <ArrowUp aria-hidden className="size-3.5" />
              {commitsAhead}
            </span>
          )}

          {/*
            "No remote" is a LOUD state rather than a quiet one, which
            Phase 32's risk section asks for by name: a repository
            with nowhere to push is the case where clearing this browser's
            storage loses the work outright.
          */}
          {origin === undefined && isReadable && (
            <span
              className={`flex items-center gap-1.5 text-sm ${TEXT_TONE["status-saturated"]}`}
              title="Nothing outside this browser has a copy of this."
            >
              <HardDrive aria-hidden className="size-3.5" />
              No remote
            </span>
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
        onForget ? <ForgetRepository repository={repository} onForget={onForget} /> : undefined
      }
    />
  );
}

/**
 * A design, linked back to the canvas it opens on.
 *
 * **Two routes, because a repository with no remote cannot use the other one.**
 * `repositoryDesign` is keyed by provider, host and project path, and a scratch
 * repository has none of them, so it is addressed by its workspace id instead.
 *
 * This rendered a scratch design as plain TEXT until 2026-08-26, with a comment
 * saying it had nowhere to point "until step 3 gives it a route of its own".
 * Step 3 shipped the route and the three creation flows have pushed to it ever
 * since — so the only way to a local design was to make one, and navigating away
 * lost it for good. A dead end no test could see, because the component was
 * doing exactly what it said.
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
function DesignExport({ repository, design, store }: DesignLinkProps) {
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

/**
 * Take a repository out of this browser.
 *
 * **The only way anything leaves**, and a workspace without one accumulates
 * whatever is ever put in it — which is how a directory named after an absent
 * value ended up in one with nothing that could remove it.
 *
 * **The warning is about what has no other copy**, not about the act. A
 * repository with a remote and nothing outstanding is a clone of something that
 * still exists, and removing it costs a re-read; one with unpushed commits or
 * no remote at all is the only copy there is. The dialog says which, and asks
 * for the name typed out only in the case that cannot be undone — which is what
 * `confirmPhrase` is for: "requiring it is a judgement about what is
 * recoverable."
 */
export function ForgetRepository({ repository, onForget }: ForgetRepositoryProps) {
  const { changedFileCount, commitsAhead, designs, origin } = repository;
  const { id, name } = repository.repository;

  const isOnlyCopy = origin === undefined || commitsAhead > 0 || changedFileCount > 0;

  return (
    <DestructiveDialog
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${name} from this browser`}>
          <Trash2 aria-hidden />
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
      consequences={
        isOnlyCopy
          ? "Anything not pushed goes with it — there is nothing to restore it from. Publish it or download a backup first if you want to keep it."
          : "The repository stays where it is. Opening a design from it makes a new clone."
      }
      {...(isOnlyCopy ? { confirmPhrase: name } : {})}
      confirmLabel="Remove"
      pendingLabel="Removing…"
      onConfirm={() => {
        onForget(id);
      }}
    />
  );
}
