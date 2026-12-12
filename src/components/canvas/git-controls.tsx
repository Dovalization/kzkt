"use client";

import { useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import {
  ArrowDown,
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
  TriangleAlert,
} from "lucide-react";

import { ActionRow } from "@/components/canvas/action-row";
import { impliedBranch, useBranchAddress } from "@/components/canvas/branch-address";
import { BranchDialog } from "@/components/canvas/branch-dialog";
import { BranchList } from "@/components/canvas/branch-list";
import { CHANGE_MARK, CHANGE_TONE } from "@/components/canvas/change-marks";
import { CommitForm } from "@/components/canvas/commit-form";
import { useDesignStore } from "@/components/canvas/design-provider";
import { PushNotConnected } from "@/components/canvas/push-not-connected";
import { StatusItem } from "@/components/canvas/status-bar";
import { ExportDesignDialog } from "@/components/designs/export-design-dialog";
import { saveAsFile } from "@/components/designs/save-as-file";
import { Badge } from "@/components/ui/badge";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { PublishDialog } from "@/components/workspace/publish-dialog";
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
import type { ReactNode } from "react";

/**
 * One git item on the status bar: what the repository is doing, and everything
 * you can do to it.
 *
 * **This is deliberately the shape Phase 38.5 deleted, and the record should
 * say so rather than let somebody rediscover it.** A status-bar popover held
 * the whole of git and reached 641 lines; Step 2 took it apart and moved every
 * control into the panel. Two things then argued it back:
 *
 * - a control row above the log stated the branch a second time, forty pixels
 *   from where the bar already said it, and
 * - a design with nothing uncommitted still paid a row for controls it could
 *   not use.
 *
 * **What is different this time, and what makes it defensible.** The commit log
 * has a panel of its own — it did not before, so the popover used to be the
 * only surface for history as well as for actions, which is what made the panel
 * below it decorative. And a hover on this item summarises the working tree
 * without opening anything, so the state is readable at a glance rather than
 * only after a press.
 *
 * **What would say this was wrong again:** the panel going quiet. If History
 * stops being where somebody reads what happened, this item has become the only
 * door a second time and the same growth follows. Phase 38.5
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

/**
 * What a sync did, in the words somebody needs.
 *
 * A refusal is the one that matters and the one a bare "nothing happened" would
 * hide: the remote HAS moved and this copy has work of its own. `refusedBecause`
 * says which work, since the two kinds need different next steps.
 */
const SYNC_SAID: Record<"current" | "updated" | "unreachable", Parameters<typeof toast.add>[0]> = {
  current: { title: "Already up to date" },
  updated: { title: "Took the repository's newer version" },
  unreachable: { title: "Could not reach the repository", type: "error" },
};

/**
 * Why the sync refused, from what the copy holds.
 *
 * One sentence used to cover both, and it named commits that did not exist
 * when the work was uncommitted (A66). Neither kind is fixed by a push: the
 * remote is ahead, so the conflict dialog is where both go next.
 */
const refusedBecause = (
  snapshot: BoundRepository["snapshot"],
): Parameters<typeof toast.add>[0] => ({
  title: "Cannot take it without losing work",
  description:
    snapshot.changes.length > 0
      ? "Uncommitted work here would be overwritten. Commit first, then choose a version."
      : "This clone has commits of its own. Choose which version to keep.",
  type: "error",
});

const TONE: Record<LocalRepositoryState, Tone | undefined> = {
  saved: "status-idle",
  uncommitted: undefined,
  ahead: "warning",
  pushing: undefined,
  behind: "warning",
  conflicted: "status-saturated",
  unreachable: "status-saturated",
  "not-connected": "status-saturated",
  absent: "status-saturated",
};

const toneClass = (state: LocalRepositoryState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

interface GitPanelProps {
  /**
   * Every action, on the branch's own line.
   *
   * Split across two lines by subject for a while — branching beside the
   * branch, pushing beside the line saying where the work lives — which spent a
   * whole row on two icons. One line of four is smaller than the labels it
   * replaced, and it makes the panel one line when there is nothing to commit.
   */
  branchActions: ReactNode;
  remoteActions: ReactNode;
  branch: string;
  /** Every branch this repository has, so the name itself can switch. */
  branches: string[];
  onSwitch: (name: string) => void;
  changes: FileChange[];
  /** The repository's default branch — the one an address with no query means. */
  fallback: string;
  /** Whether the branch list is expanded, owned above so a switch can close it. */
  isListOpen: boolean;
  onToggleBranches: () => void;
  onDelete: (name: string) => void;
  state: LocalRepositoryState;
  failure: string | undefined;
  /** Where it pushes, when it has somewhere — the header links to it. */
  remote: RemoteHome | undefined;
  /** The branches the remote has, so the list can mark the local-only ones. */
  remoteBranches: string[];
  commitsAhead: number;
}

/**
 * The moment a branch becomes proposable, said out loud.
 *
 * **Called from the COMMIT path as well as the sync one, and the commit path is
 * the one that matters.** `BoundRepository.commit` has always pushed —
 * `repository-binding.ts` runs `refresh()` then `sendUnpushed()` — so by the
 * time anybody presses sync there is usually nothing left to send, and hooking
 * only sync meant the offer never appeared in the ordinary flow. That was found
 * by committing and pushing a real branch and watching nothing happen; the
 * unit tests could not see it, because what they check is the URL.
 *
 * Sync keeps its call for the case that remains: a push that failed and is
 * being retried, which `push()` is separate from `commit()` for.
 *
 * **Guarded on `reached`, never on the snapshot.** The one in scope here was
 * captured before the push, so it still says work is outstanding — and a
 * failed push must not be followed by an offer to propose what did not arrive.
 */
const offerToPropose = (repository: BoundRepository | null, reached: boolean) => {
  const remote = repository?.home.remote;
  if (!reached || remote === undefined) return;

  const branch = repository?.snapshot.branch;
  const proposal = toProposal({
    remote,
    branch,
    // The push is the evidence: it landed, so the remote has this branch and
    // nothing is left behind.
    isOnRemote: true,
    commitsAhead: 0,
  });
  if (proposal === undefined) return;

  toast.add({
    title: `Pushed ${branch ?? "the branch"}`,
    // The provider's own noun, because the page this opens uses it — and on
    // GitLab a "pull request" is simply the wrong word.
    description: `Open a ${proposal.noun} into ${remote.defaultBranch}?`,
    actionProps: {
      // Short, because the line above it already asks the whole question. The
      // panel's own control carries the full phrase instead, since an icon with
      // a `title` has nowhere else to say it.
      children: "Open",
      onClick: () => {
        window.open(proposal.url, "_blank", "noopener,noreferrer");
      },
    },
  });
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
   * One panel, and a press only decides whether it stays.
   *
   * It had two depths for a while — a compact hover version that grew on press
   * — and the actions moving behind a `⋯` took the reason away: what the
   * expansion revealed was three full-width buttons, and a menu hides those in
   * a corner of the line the branch is already on. What is left varies by STATE
   * rather than by a toggle, since the commit form exists exactly when the
   * working tree has something in it.
   *
   * That also retires the state machine the two depths needed, which is where
   * both interaction bugs lived: a press that closed the panel while the
   * pointer was still on the trigger, and a press Base UI answered with a
   * dismissal of its own.
   */
  /**
   * A press opens it, a press closes it, and hover does nothing.
   *
   * **Hover-to-open was right for a panel you read and wrong for one you use.**
   * It arrived when this was a two-depth thing — a summary on hover that grew
   * on press — and outlived the depth: the panel is a branch list, a commit
   * form and two dialogs now, and every one of them needs the pointer to travel
   * from the trigger into the content. That crossing is a gap, the gap is a
   * `mouseleave`, and the panel would only survive it if you had ALREADY
   * pressed to pin. So it flickered, and the things inside it could not be
   * reached without knowing to press first.
   *
   * `isFixed` went with it. One press, one state, and the two interaction bugs
   * that lived in the old machine cannot recur: a press that closed the panel
   * while the pointer was still on the trigger, and a press Base UI answered
   * with a dismissal of its own.
   */
  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) setIsListOpen(false);
  };

  const toAddress = useBranchAddress();

  /** A commit lands and the panel has said what it was for. */
  const onCommitted = (reached: boolean) => {
    setIsOpen(false);
    setIsListOpen(false);
    offerToPropose(repository, reached);
  };

  if (!repository) return null;

  const { state, failure, changes, branch, branches, remoteBranches, commitsAhead, hasRemote } =
    repository.snapshot;
  // Nothing was pushed when there is nowhere to push to.
  const stateLabel = state === "saved" && !hasRemote ? "Saved" : LABEL[state];

  const onSwitch = (name: string) => {
    setIsListOpen(false);
    void repository
      .switchTo(name)
      // The address follows the canvas, so a reload lands where you left and a
      // link carries the version. `branch-address.ts` has the rule.
      .then(() => {
        toAddress(name, repository.home);
      })
      .catch(() => {
        toast.add({ title: `Could not switch to ${name}` });
      });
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
      .then((isGone) => {
        // Deleting is the one action here with nothing left on screen to show
        // it worked — the row simply stops being there, which is also what a
        // refused delete looks like. `dropBranch` answers, so this can say.
        toast.add(
          isGone
            ? {
                title: `Deleted ${name}`,
                description: "Any commits only it had are gone with it.",
              }
            : { title: `Could not delete ${name}`, type: "error" },
        );
      })
      .catch(() => {
        toast.add({ title: `Could not delete ${name}`, type: "error" });
      });
  };

  const onToggleBranches = () => {
    setIsListOpen(!isListOpen);
  };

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
              toneClass(state),
              /*
                The item marks itself as the one the panel belongs to, and does
                no more than that. Growing the trigger was tried and reads
                wrong: the thing that opened is the panel, so the panel is what
                should move.
              */
              "transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
              isOpen && "bg-accent ring-1 ring-foreground/15",
            )}
            aria-label={`${stateLabel} — ${branch}`}
          />
        }
      >
        {/*
          **The icon says what KIND of repository this is; the colour says
          whether anything is at risk.** Separate channels is what solves `No
          remote`, which is a permanent property rather than an alarm — painting
          it red for the life of every design with no remote is an indicator always lit,
          which ADR-033 rules out and nobody reads by the time it means
          something. The risk is already computed: a repository with no remote
          counts its commits as unpushed, so one with work in it takes the amber
          and a clean one stays grey.
        */}
        {state === "pushing" ? (
          <Spinner aria-hidden className="size-3.5" />
        ) : needsAttention(state) ? (
          <TriangleAlert aria-hidden className="size-3.5" />
        ) : state === "behind" ? (
          <ArrowDown aria-hidden className="size-3.5" />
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
        className="flex w-80 cursor-default flex-col gap-3 p-0 select-none"
      >
        <GitPanel
          branch={branch}
          changes={changes}
          state={state}
          failure={failure}
          remote={repository.home.remote}
          remoteBranches={remoteBranches}
          commitsAhead={commitsAhead}
          branches={branches}
          fallback={impliedBranch(repository.home)}
          onSwitch={onSwitch}
          onDelete={onDelete}
          isListOpen={isListOpen}
          onToggleBranches={onToggleBranches}
          branchActions={<BranchActions repository={repository} />}
          remoteActions={<RemoteActions repository={repository} />}
        />

        {/*
          State-aware rather than toggled: the message and the commit exist
          exactly when the working tree has something in it. Nothing to hide and
          nothing to reveal — `CommitForm` answers `null` on a clean tree, and
          the panel is two lines.
        */}
        <CommitForm repository={repository} onCommitted={onCommitted} />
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
  branchActions,
  remoteActions,
  branch,
  branches,
  fallback,
  onSwitch,
  onDelete,
  isListOpen,
  onToggleBranches,
  changes,
  state,
  failure,
  remote,
  remoteBranches,
  commitsAhead,
}: GitPanelProps) {
  return (
    <div className="flex flex-col">
      {/*
        A title, and the state beside it.

        The panel had neither, and both gaps were the same gap: a user
        arriving at it had to infer the subject from the controls, and the one
        fact the controls cannot state — whether anything outside this browser
        has a copy — was a disc wedged between the branch name and the action
        icons, where it read as a fourth button.

        **A header is where a state word fits**, which is what makes this better
        than the badge it replaces rather than merely different: at the end of a
        title row there is room for `Local only` in words, so nobody has to have
        learned the glyph. The icon stays because it is what the eye lands on.
      */}
      {/*
        `PopoverHeader`/`PopoverTitle` rather than an `h2` of the right size.

        Both are `text-sm font-medium`, so this was written by hand first and
        looked identical — but the primitive is `Popover.Title`, which sets
        `aria-labelledby` on the popup, and a hand-rolled heading leaves that to
        the `aria-label` it was carrying instead. The name is now the thing on
        screen rather than a second string that can drift from it.
      */}
      {/*
        The repository names itself, when it has a name.

        `Repository` above `acme/designs` is a label above the
        thing it labels — the heading said the category and the value sat beside
        it in the corner reserved for state, which is not what a project path
        is. So the path IS the title when there is one, and the word only
        appears for a design that has no repository to name.

        The `Local only` badge keeps the right-hand slot for exactly that case,
        because it IS state: a design with no remote is the one thing here
        somebody has to be told.
      */}
      <PopoverHeader className="flex-row items-center gap-2 border-b border-border px-3 py-2">
        {remote ? (
          <PopoverTitle className="min-w-0">
            <a
              href={`https://${remote.host}/${remote.projectPath}`}
              target="_blank"
              rel="noreferrer"
              title={`${remote.host}/${remote.projectPath}`}
              className="focus-ring -mx-1 flex min-w-0 items-center gap-1.5 rounded-sm px-1 hover:text-primary"
            >
              <GitProviderMark gitProvider={remote.gitProvider} className="size-4 shrink-0" />
              <span className="truncate font-mono">{remote.projectPath}</span>
            </a>
          </PopoverTitle>
        ) : (
          <>
            <PopoverTitle>Repository</PopoverTitle>
            <span
              className={cn(
                "ml-auto flex items-center gap-1 text-xs",
                /*
                  Toned by risk rather than by condition. Having no remote is
                  permanent, and a permanent amber is an indicator nobody reads
                  by the time it matters — so it takes the tone only once there
                  is something here that exists nowhere else. ADR-007
                */
                commitsAhead > 0 || changes.length > 0
                  ? TEXT_TONE.warning
                  : "text-muted-foreground",
              )}
            >
              <HardDrive aria-hidden className="size-3.5" />
              Local only
            </span>
          </>
        )}
      </PopoverHeader>

      <div className="flex flex-col gap-1 px-3 py-2">
        {/*
          No word for a clean tree, because the absence of a list is the word.

          This said "Clean" on its own line, then inline before the branch, and
          neither earned the space: a `*` on the branch and a list below it
          already answer "is there anything", and a panel that states the
          negative case out loud is a panel that says something every time it
          has nothing to say.
        */}
        <div className="flex items-center gap-1.5 text-xs">
          {/*
            The selected branch is a `Badge`, and the icon lives inside it.

            It was a bare `font-mono` string beside a loose `GitBranch`, which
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
              className="max-w-40 min-w-0 cursor-pointer font-mono"
              render={
                <button
                  type="button"
                  onClick={onToggleBranches}
                  aria-expanded={isListOpen}
                  title="Branches"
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
          ) : (
            <Badge variant="outline" className="max-w-40 min-w-0 font-mono">
              <GitBranch aria-hidden data-icon="inline-start" className="shrink-0" />
              <span className="truncate">
                {branch}
                {changes.length > 0 && "*"}
              </span>
            </Badge>
          )}

          {/*
            Every action on the branch's own line: four icons take less room
            than the row of labels they replaced, and one line is the whole
            panel when there is nothing to commit.
          */}
          <span className="ml-auto flex shrink-0 items-center gap-0.5">
            {branchActions}
            {remoteActions}
          </span>
        </div>

        {isListOpen && (
          <BranchList
            branch={branch}
            branches={branches}
            fallback={fallback}
            remote={remote?.host}
            onRemote={remoteBranches}
            changes={changes}
            onSwitch={onSwitch}
            onDelete={onDelete}
          />
        )}

        {changes.length > 0 && (
          <ul className="flex flex-col gap-0.5 font-mono text-2xs text-muted-foreground">
            {changes.slice(0, 4).map((change) => (
              <li key={change.path} className="flex items-center gap-1.5">
                <span aria-hidden className={CHANGE_TONE[change.kind]}>
                  {CHANGE_MARK[change.kind]}
                </span>
                <span className="truncate">{change.path}</span>
              </li>
            ))}
            {changes.length > 4 && <li>+{changes.length - 4} more</li>}
          </ul>
        )}

        {/* The provider's own words. "Cannot reach the repository" sends people
            to a server log; "Resource not accessible by integration" sends them
            to the App's permissions, which is where the answer is. */}
        {state === "not-connected" && <PushNotConnected />}
        {failure && (
          <p className={cn("text-xs", needsAttention(state) && TEXT_TONE["status-saturated"])}>
            {failure}
          </p>
        )}
      </div>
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
  const { branch, branches, changes } = repository.snapshot;
  const toAddress = useBranchAddress();

  const onStartBranch = (name: string, from: string) => {
    void repository
      .startBranch(name, from)
      // Creating moves you onto it, so the address has to move too — the same
      // rule a switch follows, for the same reason.
      .then(() => {
        toAddress(name, repository.home);
      })
      .catch(() => {
        toast.add({ title: `Could not create ${name}` });
      });
  };

  return (
    <BranchDialog
      current={branch}
      branches={branches}
      isDirty={changes.length > 0}
      suggested={toBranchName(repository.draftMessage().subject)}
      onStart={onStartBranch}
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
function RemoteActions({ repository }: { repository: BoundRepository }) {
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
    void repository.bundle().then((bytes) => {
      if (bytes === undefined) {
        toast.add({ title: "Nothing to back up yet", description: "Commit something first." });
        return;
      }

      saveAsFile(bytes as BlobPart, `${branch}.bundle`);
    });
  };

  // The design as the board holds it now, with the edits not yet committed.
  const buildDesignText = () => {
    const { design, workload } = designStore.getState();
    return Promise.resolve(toDesignText(toDesignDocument(design, workload)));
  };

  return (
    <div className="flex items-center gap-0.5">
      {!hasRemote && (
        <PublishDialog
          workspaceId={repository.home.workspaceId}
          repositoryId={repository.home.repositoryId}
          design={toDesignName(repository.home.designPath)}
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
 * **Push and pull were two items and that was one too many.** They are not two
 * decisions: what a person wants is for this copy and the remote to agree, and
 * which direction that takes is a fact about the state rather than a choice
 * worth offering. It shipped as separate arrows for about an hour and reading
 * the bar meant working out which one applied.
 *
 * So it takes first and sends second, which is git's own order and the only
 * safe one: pushing onto a branch that has moved is what gets rejected, and
 * taking first is what makes the push a fast-forward. A `refused` sync stops
 * there rather than pushing anyway — the remote moved AND there is work here,
 * so the send would fail for the same reason the take did.
 *
 * **The count is what the bar SHOWS, and it is outgoing only.** Incoming
 * commits are never counted — `behind` comes from a push the remote rejected,
 * not from comparing refs — so there is no `↓N` to pair with it, and printing
 * `0↓` would be a figure nobody checked beside one that was.
 */
export function SyncItem() {
  const repository = useRepositoryBinding();
  const [isSyncing, setIsSyncing] = useState(false);

  const onSync = () => {
    setIsSyncing(true);
    void repository
      ?.sync()
      .then(async (taken) => {
        // A refusal is not a reason to try the other direction: it means the
        // branch moved under work that is still here, which is what a push
        // would be rejected for as well.
        // The conflict dialog opens on a divergence and says why, so no toast
        // over it. A refusal with no dialog still needs one.
        if (taken === "diverged") return;
        if (taken === "refused") {
          toast.add(refusedBecause(repository.snapshot));
          return;
        }
        if (taken === "unreachable") {
          toast.add(SYNC_SAID[taken]);
          return;
        }

        if (repository.snapshot.commitsAhead === 0) {
          toast.add(SYNC_SAID[taken]);
          return;
        }

        offerToPropose(repository, await repository.push());
      })
      .catch(() => {
        toast.add({ title: "Could not reach the repository", type: "error" });
      })
      .finally(() => {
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
    <StatusItem
      className={cn("gap-0.5", commitsAhead > 0 && TEXT_TONE.warning)}
      onClick={onSync}
      aria-label={isSyncing ? "Syncing…" : label}
      title={isSyncing ? "Syncing…" : label}
    >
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
  );
}
