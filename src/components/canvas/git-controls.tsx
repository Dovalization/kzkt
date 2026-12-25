"use client";

import { useCallback, useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CloudUpload,
  FileCode,
  GitBranch,
  GitBranchPlus,
  GitPullRequestArrow,
  HardDrive,
  MoveDown,
  MoveUp,
  Package,
  RefreshCw,
  TriangleExclamationPoint,
} from "lucide-react";

import { ActionRow, NamedActions } from "@/components/canvas/action-row";
import { impliedBranch, useBranchAddress } from "@/components/canvas/branch-address";
import { BranchDialog } from "@/components/canvas/branch-dialog";
import { BranchList } from "@/components/canvas/branch-list";
import { CommitForm } from "@/components/canvas/commit-form";
import { useDesignStore } from "@/components/canvas/design-provider";
import { downloadBackup } from "@/components/canvas/download-backup";
import { COMMIT_ACTION, useGitPanelRequest } from "@/components/canvas/git-panel-request";
import { OtherChanges } from "@/components/canvas/other-changes";
import { PushNotConnected } from "@/components/canvas/push-not-connected";
import { RepositoryFailure } from "@/components/canvas/repository-failure";
import { readRepositoryError } from "@/components/canvas/repository-origin";
import { hasWorkUnderSwitch } from "@/components/canvas/repository-snapshot";
import { StatusItem } from "@/components/canvas/status-bar";
import { StatusIcon } from "@/components/canvas/status-icon";
import { offerToPropose, syncAndSend } from "@/components/canvas/sync-repository";
import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { useReturnAddress } from "@/components/git-provider/connection-link";
import { Badge } from "@/components/ui/badge";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { toast, toNamedMessage } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PublishDialog } from "@/components/workspace/publish-dialog";
import { usePublishReturn } from "@/components/workspace/publish-return";
import { showFailure } from "@/components/workspace/show-failure";
import { toBranchName } from "@/git-provider/commit-message";
import { toProposal } from "@/git-provider/propose";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";
import { needsAttention } from "@/workspace/local-repository-state";

import { useRepositoryBinding } from "./design-provider";

import type { BoundRepository } from "./design-provider";
import type { RemoteHome } from "@/app/scenes";
import type { Tone } from "@/shared/lib/colours";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";
import type { FileChange } from "@/workspace/status";
import type { ReactElement } from "react";

/**
 * One git item on the status bar: what the repository is doing, and everything you can do to it.
 */

const LABEL: Record<LocalRepositoryState, string> = {
  saved: "Pushed",
  uncommitted: "Uncommitted",
  ahead: "Only in this browser",
  pushing: "Pushing…",
  behind: "Branch moved",
  conflicted: "Edits not reapplied",
  unreachable: "Cannot reach the repository",
  "not-connected": "Not connected",
  absent: "Not on this branch",
};

const TONE: Record<LocalRepositoryState, Tone | undefined> = {
  saved: "status-idle",
  uncommitted: undefined,
  ahead: undefined,
  pushing: undefined,
  behind: undefined,
  conflicted: "status-saturated",
  unreachable: "status-saturated",
  "not-connected": "status-saturated",
  absent: "status-saturated",
};

const PROBLEM_RING = {
  "status-saturated": "ring-status-saturated/45",
  warning: "ring-warning/45",
} as const;

const PROBLEM_ICON = {
  "status-saturated": <StatusIcon aria-hidden label="errors" />,
  warning: <TriangleExclamationPoint aria-hidden />,
} as const;

/** Red where the repository cannot be reached or written, yellow where a choice is open. */
const toProblemTone = (state: LocalRepositoryState): "status-saturated" | "warning" | undefined => {
  // `behind` comes from a push that the remote refused, and the choice of a version is open.
  if (state === "behind") return "warning";
  if (!needsAttention(state)) return undefined;
  return state === "absent" ? "warning" : "status-saturated";
};

const toneClass = (state: LocalRepositoryState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

interface RemoteActionsProps {
  repository: BoundRepository;
  isPublishReturn: boolean;
}

interface GitPanelProps {
  branch: string;
  /** Every branch this repository has, so the name itself can switch. */
  branches: string[];
  onSwitch: (name: string) => void;
  changes: FileChange[];
  otherChanges: FileChange[];
  /** The repository's default branch — the one an address with no query means. */
  fallback: string;
  /** Whether the branch list is expanded, owned above so a switch can close it. */
  isListOpen: boolean;
  onToggleBranches: () => void;
  onDelete: (name: string) => void;
  state: LocalRepositoryState;
  /** Where it pushes, when it has somewhere — the header links to it. */
  remote: RemoteHome | undefined;
  /** The branches the remote has, so the list can mark the local-only ones. */
  remoteBranches: string[];
}

/** The address follows the canvas, so a reload lands on the branch, and a link carries it. */
const switchBranch = async (
  repository: BoundRepository,
  name: string,
  toAddress: ReturnType<typeof useBranchAddress>,
): Promise<void> => {
  try {
    await repository.switchTo(name);
    toAddress(name, repository.home);
  } catch (error) {
    showFailure({
      title: { action: "Could not switch to", name, thing: "the branch" },
      ...readRepositoryError(error, repository),
      steps: {
        commit: COMMIT_ACTION,
        retry: {
          children: "Try again",
          onClick: () => void switchBranch(repository, name, toAddress),
        },
      },
    });
  }
};

export function GitControls() {
  const repository = useRepositoryBinding();
  /*
   * Both open states, because one gates the other.
   *
   * The item carries a hover summary AND a press-to-open form, and a tooltip
   * that stayed up while the form was open would stack two panels on one
   * control. Tracking the tooltip's own state is what lets the form veto it —
   * mixing a controlled `open` with an uncontrolled one warns, so both are
   * controlled.
   */
  const [isOpen, setIsOpen] = useState(false);
  /*
   * The branch list, closed on every open.
   *
   * It expands the panel, and a panel that reopens taller than it was left is
   * one that remembers a disclosure nobody asked it to remember, so
   * `onOpenChange` clears it on the way out.
   */
  const [isListOpen, setIsListOpen] = useState(false);

  /*
   * Publish was open here before a trip to connect, so this panel and the dialog in it open again.
   * Closing the panel forgets it, or the dialog would open each time that the panel does.
   */
  const address = useReturnAddress();
  const [isPublishReturn, setIsPublishReturn] = useState(false);
  const openPublish = useCallback(() => {
    setIsOpen(true);
    setIsPublishReturn(true);
  }, []);
  usePublishReturn({ address, isReady: repository !== null, open: openPublish });
  const openPanel = useCallback(() => {
    setIsOpen(true);
  }, []);
  useGitPanelRequest(openPanel);

  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (open) {
      // An edit looks at its own design only, and the panel lists the others too.
      void repository?.readAgain();
      return;
    }
    setIsListOpen(false);
    setIsPublishReturn(false);
  };

  const toAddress = useBranchAddress();

  const handleLeave = () => {
    onOpenChange(false);
  };

  /** A commit lands and the panel has said what it was for. */
  const onCommitted = (reached: boolean) => {
    setIsOpen(false);
    setIsListOpen(false);
    offerToPropose(repository, reached);
  };

  if (!repository) return null;

  const { state, changes, otherChanges, branch, branches, remoteBranches, hasRemote } =
    repository.snapshot;
  // Nothing was pushed when there is nowhere to push to.
  const stateLabel = state === "saved" && !hasRemote ? "Saved" : LABEL[state];

  const onSwitch = (name: string) => {
    setIsListOpen(false);
    void switchBranch(repository, name, toAddress);
  };

  /*
   * The list stays open, unlike a switch.
   *
   * Deleting is the one action here somebody plausibly does twice in a row —
   * tidying up after a session of branching — and collapsing the list would
   * make the second one start over.
   */
  const onDelete = (name: string) => {
    void repository
      .dropBranch(name)
      .then(() => {
        // Deleting is the one action here with nothing left on screen to show
        // it worked: the row simply stops being there.
        toast.add({
          ...toNamedMessage({
            action: "Deleted",
            name,
            thing: "the branch",
            sentence: "Any commits only it had are gone with it.",
          }),
          type: "success",
        });
      })
      .catch((error: unknown) => {
        showFailure({
          title: { action: "Could not delete", name, thing: "the branch" },
          ...readRepositoryError(error, repository),
        });
      });
  };

  const onToggleBranches = () => {
    setIsListOpen(!isListOpen);
  };

  const isLineAboveForm = isListOpen && hasWorkUnderSwitch(repository.snapshot);
  const problemTone = toProblemTone(state);
  const ringClass = problemTone === undefined ? "ring-border" : PROBLEM_RING[problemTone];

  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      {/*
        Hover says where things stand; press adds what you can do about it.

        The same panel either way — same anchor, same shell, same summary at the
        top — so pressing reads as the compact version growing rather than one
        surface being swapped for another. It was a Tooltip beside a Popover
        first, which cross-faded two panels and could never animate as one.
      */}
      <PopoverTrigger
        render={
          <StatusItem
            className={cn(
              "font-sans",
              toneClass(state),
              "transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
              isOpen && "bg-accent ring-1 ring-border",
            )}
            aria-label={`${stateLabel} — ${branch}`}
          />
        }
      >
        {/*
          **The icon says where the repository stands; colour is kept for a
          fault.** Work that is only in this browser, a branch that moved and a
          repository with no remote are facts, so they take an icon and stay
          neutral (UI.md §8.4). An indicator that is always lit is one that
          ADR-033 rules out, and nobody reads it by the time it means something.
        */}
        {state === "pushing" ? (
          <Spinner aria-hidden className="size-3.5" />
        ) : needsAttention(state) ? (
          <TriangleExclamationPoint aria-hidden className="size-3.5" />
        ) : state === "behind" ? (
          <ArrowDown aria-hidden className="size-3.5" />
        ) : state === "ahead" ? (
          <ArrowUp aria-hidden className="size-3.5" />
        ) : hasRemote ? (
          <GitBranch aria-hidden className="size-3.5" />
        ) : (
          <HardDrive aria-hidden className="size-3.5" />
        )}
        <span>
          {branch}
          {changes.length > 0 && "*"}
        </span>
      </PopoverTrigger>

      {/*
        The same panel, expanded — not a second one.

        Hover and press anchor to the same corner, wear the same shell and open
        with the same summary, so pressing reads as the compact version growing
        rather than as one surface being swapped for another. What the press
        adds is everything you can DO; what both always say is where the
        repository stands. Phase 38.5
      */}
      <PopoverContent
        side="top"
        align="start"
        /*
          `cursor-default` and `select-none` because the pointer flickered
          between an I-beam and an arrow crossing the panel: the summary is text
          and the icons are buttons, so every boundary changed the cursor. None
          of this is text somebody selects — it is a readout — so it takes the
          arrow throughout and the controls put the pointer back.
        */
        className={cn(
          "flex w-96 cursor-default flex-col gap-0 overflow-hidden p-0 select-none",
          ringClass,
        )}
      >
        <GitPanel
          branch={branch}
          changes={changes}
          otherChanges={otherChanges}
          state={state}
          remote={repository.home.remote}
          remoteBranches={remoteBranches}
          branches={branches}
          fallback={impliedBranch(repository.home)}
          onSwitch={onSwitch}
          onDelete={onDelete}
          isListOpen={isListOpen}
          onToggleBranches={onToggleBranches}
        />

        {/*
          State-aware rather than toggled: the message and the commit exist
          exactly when the working tree has something in it. Nothing to hide and
          nothing to reveal — `CommitForm` answers `null` on a clean tree, and
          the panel is two lines.
        */}
        <div className={isLineAboveForm ? "border-t border-border pt-3" : undefined}>
          <CommitForm
            repository={repository}
            onCommitted={onCommitted}
            onOpenHistory={handleLeave}
          />
          <OtherChanges repository={repository} onLeave={handleLeave} />
        </div>

        <NamedActions value>
          <div className="flex flex-col border-t border-border p-1.5">
            <BranchActions repository={repository} />
            <RemoteActions repository={repository} isPublishReturn={isPublishReturn} />
          </div>
        </NamedActions>
      </PopoverContent>
    </Popover>
  );
}

/**
 * What is waiting, in the space a tooltip has.
 *
 * **The answer to the one thing moving the working tree onto the bar costs.**
 * The paths are behind a press now, so without this a user would have to open
 * a form to learn what a `*` is about. A few paths and then a count: a hover
 * panel that grows with the working tree has stopped being a summary.
 */
function GitPanel({
  branch,
  branches,
  fallback,
  onSwitch,
  onDelete,
  isListOpen,
  onToggleBranches,
  changes,
  otherChanges,
  state,
  remote,
  remoteBranches,
}: GitPanelProps) {
  const problemTone = toProblemTone(state);
  const problemBar =
    problemTone === undefined ? {} : { tone: problemTone, icon: PROBLEM_ICON[problemTone] };

  return (
    <div className="flex flex-col">
      {/* The repository names itself where it has a name, and `Local only` is state, so it
          keeps the right-hand side for the design that has none. */}
      <PanelCardHeader {...problemBar}>
        {remote ? (
          <PopoverTitle render={<PanelCardTitle />}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <a
                    href={`https://${remote.host}/${remote.projectPath}`}
                    target="_blank"
                    rel="noreferrer"
                    className="-mx-1 flex min-w-0 items-center gap-1.5 rounded-sm px-1 focus-ring hover:text-primary"
                  />
                }
              >
                <GitProviderMark gitProvider={remote.gitProvider} className="size-4 shrink-0" />
                <span className="truncate font-mono">{remote.projectPath}</span>
              </TooltipTrigger>
              <TooltipContent>{`${remote.host}/${remote.projectPath}`}</TooltipContent>
            </Tooltip>
          </PopoverTitle>
        ) : (
          <>
            <PopoverTitle render={<PanelCardTitle />}>Repository</PopoverTitle>
            <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
              <HardDrive aria-hidden className="size-3.5" />
              Local only
            </span>
          </>
        )}
      </PanelCardHeader>

      <PanelCardBody>
        <div className="flex items-center gap-1.5 text-xs">
          {/*
            The selected branch is a `Badge`, and the icon lives inside it.

            It was a bare string beside a loose `GitBranch`, which
            put the one thing this panel is ABOUT in the same weight as the
            `↑N` next to it — and left the icon reading as decoration rather
            than as part of the name. A pill makes the branch one object, which
            is what it is, and gives the disclosure something to be.

            `outline` rather than a fill: it reads as a control rather than a
            label, which is what it is — and it matches the bordered `From`
            select in the Create branch dialog, so the two places you pick a
            branch look like the same kind of thing.

            `render` rather than a wrapper: `Badge` is a `useRender` component,
            so it BECOMES the button instead of nesting one, and there is no
            second focusable element inside a control.
          */}
          {branches.length > 1 ? (
            <Tooltip>
              <Badge
                variant="outline"
                /*
                Capped, not merely shrinkable.
                
                `min-w-0` alone lets the name grow until the row runs out and
                only then truncates, so the actions sit in a different place
                for every branch — and `w-80` is fixed, so a long enough name
                pushed them off the panel entirely. A ceiling means the icons
                are always in the same spot and the name is the only thing that
                varies.
              */
                className="max-w-40 min-w-0 cursor-pointer"
                render={
                  <TooltipTrigger
                    render={
                      <button type="button" onClick={onToggleBranches} aria-expanded={isListOpen} />
                    }
                  />
                }
              >
                <GitBranch aria-hidden data-icon="inline-start" className="shrink-0" />
                <span className="truncate">
                  {branch}
                  {changes.length > 0 && "*"}
                </span>
                <ChevronDown
                  aria-hidden
                  data-icon="inline-end"
                  className={cn(
                    "shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                    isListOpen && "rotate-180",
                  )}
                />
              </Badge>
              <TooltipContent>Branches</TooltipContent>
            </Tooltip>
          ) : (
            <Badge variant="outline" className="max-w-40 min-w-0">
              <GitBranch aria-hidden data-icon="inline-start" className="shrink-0" />
              <span className="truncate">
                {branch}
                {changes.length > 0 && "*"}
              </span>
            </Badge>
          )}
        </div>

        {isListOpen && (
          <BranchList
            branch={branch}
            branches={branches}
            fallback={fallback}
            remote={remote?.host}
            onRemote={remoteBranches}
            changes={changes}
            otherChanges={otherChanges}
            onSwitch={onSwitch}
            onDelete={onDelete}
          />
        )}

        {state === "not-connected" && remote && <PushNotConnected remote={remote} />}
        <RepositoryFailure />
      </PanelCardBody>
    </div>
  );
}

/**
 * Branching, beside the branch it starts from.
 *
 * A branch carries uncommitted work with it, which is what somebody means by
 * "actually, not on main" — so unlike switching, this is offered whatever the
 * tree looks like.
 *
 * **The name is suggested rather than assumed.** It is derived from the commit
 * subject, which is the only description that exists — but a derived name with
 * no way to correct it produced `update-design` for the first branch anybody
 * made here, since that is what an untouched draft says. `BranchDialog` opens
 * with the guess in the field. `draftMessage()` is read during render, the way
 * `CommitForm` already reads it, so the guess tracks the draft.
 */
function BranchActions({ repository }: { repository: BoundRepository }) {
  const { branch, branches } = repository.snapshot;
  const isDirty = hasWorkUnderSwitch(repository.snapshot);
  const suggested = toBranchName(repository.draftMessage().subject);
  const toAddress = useBranchAddress();

  // The dialog says why a branch could not be made, so the refusal goes back to it.
  const onStartBranch = async (name: string, from: string) => {
    await repository.startBranch(name, from);
    // Creating moves you onto it, so the address has to move too — the same
    // rule a switch follows, for the same reason.
    toAddress(name, repository.home);
  };
  const onSwitch = (name: string) => {
    void switchBranch(repository, name, toAddress);
  };

  return (
    <BranchDialog
      current={branch}
      branches={branches}
      isDirty={isDirty}
      suggested={suggested}
      onStart={onStartBranch}
      onSwitch={onSwitch}
      trigger={<ActionRow icon={<GitBranchPlus className="size-3.5" />} label="Create branch" />}
    />
  );
}

/**
 * Where the work can go, beside the line that says where it currently is.
 *
 * **The icons are deliberately unalike.** An up-arrow-into-tray and a
 * down-arrow-into-tray are the same glyph mirrored, and at 14px nobody reads
 * the difference — so publishing takes a cloud, which says "somewhere else",
 * and the bundle takes a package, which says "a file you keep".
 */
function RemoteActions({ repository, isPublishReturn }: RemoteActionsProps) {
  const designStore = useDesignStore();
  const { branch, hasRemote, remoteBranches, commitsAhead } = repository.snapshot;
  const { remote, designPath } = repository.home;
  const designFileName = designPath.split("/").pop() ?? designPath;

  /*
   * The provider's own form — never a pull request opened through the API.
   * `propose.ts` has the full argument; the short version is that
   * `pull_requests: write` is granted at INSTALLATION, so adding it would make
   * every existing installation re-consent before anything worked again.
   *
   * No title or body is passed, and that is deliberate: `draftMessage()`
   * describes UNCOMMITTED work while this button requires everything pushed, so
   * it is empty here by construction. Both providers prefill from the branch's
   * own commits, which is where the sentence actually lives.
   */
  const proposal =
    remote === undefined
      ? undefined
      : toProposal({
          remote,
          branch,
          isOnRemote: branch !== undefined && remoteBranches.includes(branch),
          commitsAhead,
        });

  const onPropose = () => {
    if (proposal === undefined) return;
    // `noopener` because this is a link to somewhere else wearing a button's
    // clothes, and the opened tab has no business reaching back into this one.
    window.open(proposal.url, "_blank", "noopener,noreferrer");
  };

  const onDownloadBundle = () => {
    downloadBackup(repository, designStore);
  };

  // The design as the board holds it now, with the edits not yet committed.
  const buildDesignText = () => {
    const { design, workload } = designStore.getState();
    return Promise.resolve(toDesignText(toDesignDocument(design, workload)));
  };

  return (
    <div className="flex flex-col">
      {!hasRemote && (
        <PublishDialog
          workspaceId={repository.home.workspaceId}
          repositoryId={repository.home.repositoryId}
          design={toDesignName(repository.home.designPath)}
          isInitiallyOpen={isPublishReturn}
          trigger={
            <ActionRow
              icon={<CloudUpload className="size-3.5" />}
              label="Publish to a repository"
            />
          }
        />
      )}

      {proposal !== undefined && (
        <ActionRow
          icon={<GitPullRequestArrow className="size-3.5" />}
          label={`Open a ${proposal.noun}`}
          onClick={onPropose}
        />
      )}

      <ExportDesignDialog
        fileName={designFileName}
        readText={buildDesignText}
        trigger={<ActionRow icon={<FileCode className="size-3.5" />} label="Export design file" />}
      />

      <ActionRow
        icon={<Package className="size-3.5" />}
        label="Download backup"
        onClick={onDownloadBundle}
      />
    </div>
  );
}

/**
 * The commit the current branch was last seen at on the remote.
 *
 * **Beside the branch name rather than in it**, which is `branch @ commit` —
 * the shape a git user reads without being told. It follows HEAD, so a design
 * on `sale-prep-2026` shows that branch's commit and not the default branch's.
 * The server-rendered one did the latter, which nobody could see until the bar
 * printed both.
 *
 * Seven characters, git's own abbreviation. The full forty says nothing more to
 * a user who is going to compare it by eye.
 */
export function CommitItem() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { remoteSha } = repository.snapshot;
  if (remoteSha === "") return null;

  return <StatusItem className="text-muted-foreground-subtle">@{remoteSha.slice(0, 7)}</StatusItem>;
}

/**
 * One control for the whole exchange with the remote, the way an editor has it.
 *
 * It takes first and sends second, which is git's own order: pushing onto a branch that has moved is
 * rejected, and taking first is what makes the push a fast-forward. A `refused` sync stops there rather
 * than pushing anyway, because the send would fail for the same reason the take did.
 *
 * **The count is what the bar SHOWS, and it is outgoing only.** `behind` comes from a push the remote
 * rejected, not from comparing refs, so there is no `↓N` to pair with it.
 */
export function SyncItem() {
  const repository = useRepositoryBinding();
  const [isSyncing, setIsSyncing] = useState(false);

  const onSync = () => {
    if (!repository) return;
    setIsSyncing(true);
    void syncAndSend(repository).finally(() => {
      setIsSyncing(false);
    });
  };

  if (!repository) return null;

  const { commitsAhead, incoming, hasRemote, branch } = repository.snapshot;
  if (!hasRemote) return null;

  /*
   * **Both directions, and they are not the same sentence.** `↑` is work that
   * exists in this browser and nowhere else, which is the one worth colouring.
   * `↓` is work the remote has that this copy does not — as of the last fetch,
   * which is what every git client shows and is why pressing this is what makes
   * it current rather than a timer nobody chose.
   */
  const toSend = commitsAhead === 1 ? "1 commit" : `${commitsAhead.toString()} commits`;
  const toTake = incoming === 1 ? "1 commit" : `${incoming.toString()} commits`;
  const said = [
    commitsAhead > 0 ? `${toSend} to send` : undefined,
    incoming > 0 ? `${toTake} to take` : undefined,
  ].filter(Boolean);

  const label =
    said.length === 0
      ? `Check ${branch} against the repository`
      : `Sync ${branch} — ${said.join(", ")}`;

  return (
    <SyncTag label={isSyncing ? "Syncing…" : label}>
      <StatusItem className="gap-0.5" onClick={onSync} aria-label={isSyncing ? "Syncing…" : label}>
        {isSyncing ? (
          <Spinner aria-hidden className="size-3.5" />
        ) : (
          <RefreshCw aria-hidden className="size-3.5" />
        )}
        {commitsAhead > 0 && (
          <>
            <MoveUp aria-hidden className="size-3" />
            {commitsAhead}
          </>
        )}
        {incoming > 0 && (
          <span className={cn("flex items-center gap-0.5", TEXT_TONE["status-idle"])}>
            <MoveDown aria-hidden className="size-3" />
            {incoming}
          </span>
        )}
      </StatusItem>
    </SyncTag>
  );
}

/** The name of the sync control, as a tag. The status bar's items take no hover handlers. */
function SyncTag({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
