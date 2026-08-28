"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";

import { toDesignPath } from "kzkt/design/format/discover";
import { ArrowUp, GitBranch, HardDrive, Trash2 } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowMeta } from "@/components/ui/list-row";
import { WorkspaceListSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { TEXT_TONE } from "@/shared/lib/colours";
import { recallBranch } from "@/workspace/storage/last-branch";
import { forgetRecent } from "@/workspace/storage/recent";
import { forgetRepository, readRepositories } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * What this browser is holding, and how much of it is only here.
 *
 * **The one surface that answers a question nothing else can.** A design's own
 * status bar says where THAT design stands; this says it for every repository
 * at once, including the ones nobody has open — which is the case the risk
 * actually lives in. A browser can clear its storage, and work that is only
 * here goes with it. `docs/MILESTONE-33.md`
 *
 * **A client component, and it has to be.** The answer is in IndexedDB, so no
 * server render can produce it: the list arrives after mount. That is the shape
 * Phase 35 makes ordinary when designs leave Postgres — this is the first place
 * it is true.
 *
 * It reads no provider API at all, which is what makes it a different thing
 * from `/repositories`. That one asks GitHub what exists; this one asks the
 * disk. `docs/MILESTONE-30.md` declined merging them, and the reason stands:
 * a merged list needs an index cache and the webhooks to invalidate it.
 */

/** What the read produced, or that it has not finished. */
type Listing = { kind: "reading" } | { kind: "read"; repositories: WorkspaceRepository[] };

interface WorkspaceListProps {
  /** One per signed-in person, so two accounts never share a disk. */
  workspaceId: string;
}

interface RepositoryRowProps {
  /** Passed down for the remembered branch on each design's link. */
  workspaceId: string;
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

/**
 * A subscription to nothing.
 *
 * The remembered branch is written by another PAGE — the canvas — so it cannot
 * change while this list is on screen, and there is no event to listen for.
 * Module scope keeps the reference stable, which is what stops
 * `useSyncExternalStore` resubscribing on every render.
 */
const subscribeToNothing = () => () => {};

interface DesignLinkProps {
  repository: WorkspaceRepository;
  design: string;
  /** Needed to read the remembered branch, which both stores key by account. */
  workspaceId: string;
}

export function WorkspaceList({ workspaceId }: WorkspaceListProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    // A const-owned flag rather than a rebind: the read is async and the
    // component can unmount before it lands, and setting state after that is
    // a warning at best and a leak at worst.
    const mounted = { isCurrent: true };
    void readRepositories(workspaceId).then((repositories) => {
      if (mounted.isCurrent) setListing({ kind: "read", repositories });
    });
    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId]);

  if (listing.kind === "reading") {
    return <WorkspaceListSkeleton label="Reading this browser’s storage" />;
  }

  const forget = (id: string) => {
    void forgetRepository(workspaceId, id)
      .then((isGone) => {
        // A removal that did nothing used to look exactly like one that
        // worked — the list filtered optimistically and a reload put the row
        // back. `forgetRepository` answers now, so this can tell them apart.
        if (!isGone) {
          toast.add({ title: "That could not be removed", type: "error" });
          return;
        }

        // Its history goes with it: a repository that has left this browser is
        // not somewhere anybody was recently, and leaving the entry would put a
        // dead row at the top of the page.
        forgetRecent(workspaceId, id);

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
  const local = listing.repositories.filter((each) => each.repository.remote === undefined);
  if (local.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing that lives only here. A design made in this browser stays in this section until you
        publish it to a repository.
      </p>
    );
  }

  return (
    <List>
      {local.map((each) => (
        <RepositoryRow
          key={each.repository.id}
          repository={each}
          onForget={forget}
          workspaceId={workspaceId}
        />
      ))}
    </List>
  );
}

/**
 * One repository: what it is called, where it goes, and what is only here.
 *
 * The marks are the status bar's, deliberately — `main*` and `↑2` mean the same
 * things in both places, and a reader who has learned them once should not have
 * to learn a second vocabulary for the same facts.
 */
export function RepositoryRow({ repository, onForget, workspaceId, href }: RepositoryRowProps) {
  const { designs, branch, uncommitted, unpushed, origin } = repository;
  const { name, remote } = repository.repository;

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
          <span className="truncate text-base">{name}</span>
        ) : (
          <Link href={href} className="truncate text-base underline-offset-4 hover:underline">
            {name}
          </Link>
        )
      }
      badges={
        <>
          {unpushed > 0 && (
            <span
              className={`flex items-center gap-1 font-mono text-sm ${TEXT_TONE["status-queueing"]}`}
            >
              <ArrowUp aria-hidden className="size-3.5" />
              {unpushed}
            </span>
          )}

          {/*
            "No remote" is a LOUD state rather than a quiet one, which
            `docs/MILESTONE-32.md`'s risk section asks for by name: a repository
            with nowhere to push is the case where clearing this browser's
            storage loses the work outright.
          */}
          {remote === undefined && (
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
        designs.length === 0 ? (
          <span className="text-sm text-muted-foreground">No designs in the working tree.</span>
        ) : (
          // The designs are LINKS, which is why this row has no `href` of its
          // own: a row that navigated as a whole would swallow the clicks that
          // are the most useful thing on this page.
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {designs.map((design) => (
              <DesignLink
                key={design}
                repository={repository}
                design={design}
                workspaceId={workspaceId}
              />
            ))}
          </span>
        )
      }
      meta={
        branch !== undefined ? (
          <RowMeta>
            <GitBranch aria-hidden className="size-3.5" />
            {branch}
            {uncommitted > 0 && "*"}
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
export function DesignLink({ repository, design, workspaceId }: DesignLinkProps) {
  const { origin } = repository;
  /*
   * The remembered branch rides on the LINK, not on what a bare URL means.
   *
   * Omitting `?branch=` is `main`, always and for everyone — otherwise the same
   * address opens two different designs for two people and tells both of them
   * it is the default. So the memory changes where this SENDS you rather than
   * how the destination reads its own address, and the URL you arrive at says
   * out loud which branch you got.
   *
   * `useSyncExternalStore` rather than an effect, because `localStorage` does
   * not exist on the server and a href that differed between the two renders
   * is a hydration mismatch. Its third argument is the server snapshot — the
   * plain link, which is correct until the browser can say otherwise — and it
   * is the one hook that expresses "this value has a different answer on each
   * side" without a `setState` in an effect.
   */
  const remembered = useSyncExternalStore(
    subscribeToNothing,
    () => recallBranch(workspaceId, repository.repository.id, toDesignPath(design)),
    () => undefined,
  );

  const path = origin
    ? sceneHref.repositoryDesign(origin.host, origin.projectPath, design)
    : sceneHref.localDesign(repository.repository.id, design);
  const href = remembered === undefined ? path : `${path}?branch=${encodeURIComponent(remembered)}`;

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
  const { uncommitted, unpushed, designs } = repository;
  const { id, name, remote } = repository.repository;

  const isOnlyCopy = remote === undefined || unpushed > 0 || uncommitted > 0;

  return (
    <DestructiveDialog
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${name} from this browser`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Remove this from your browser?"
      subject={{
        icon: <HardDrive aria-hidden className="size-7" />,
        name,
        meta: `${designs.length === 1 ? "1 design" : `${designs.length.toString()} designs`}${
          remote === undefined ? " · no remote" : ""
        }`,
      }}
      warning={
        isOnlyCopy
          ? "This browser holds the only copy of some of this. Nothing else has it."
          : "This removes the local copy only."
      }
      consequences={
        isOnlyCopy
          ? "Anything not pushed goes with it — there is nothing to restore it from. Publish it or download a bundle first if you want to keep it."
          : "The repository stays where it is. Opening a design from it makes a fresh copy."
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
