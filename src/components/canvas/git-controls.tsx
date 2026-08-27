"use client";

import { useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CloudUpload,
  GitBranch,
  GitBranchPlus,
  HardDrive,
  Package,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { impliedBranch, useBranchAddress } from "@/components/canvas/branch-address";
import { BranchDialog } from "@/components/canvas/branch-dialog";
import { CHANGE_MARK, CHANGE_TONE } from "@/components/canvas/change-marks";
import { CommitForm } from "@/components/canvas/commit-form";
import { StatusItem } from "@/components/canvas/status-bar";
import { Badge } from "@/components/ui/badge";
import { DestructiveDialog } from "@/components/ui/dialog";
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
 * door a second time and the same growth follows. `docs/MILESTONE-38.5.md`
 */

const LABEL: Record<LocalRepositoryState, string> = {
  saved: "Pushed",
  uncommitted: "Uncommitted",
  unpushed: "Only on this device",
  pushing: "Pushing…",
  behind: "Branch moved",
  conflicted: "Edits not reapplied",
  unreachable: "Cannot reach the repository",
  absent: "Not on this branch",
};

const TONE: Record<LocalRepositoryState, Tone | undefined> = {
  saved: "status-idle",
  uncommitted: undefined,
  unpushed: "status-queueing",
  pushing: undefined,
  behind: "status-queueing",
  conflicted: "status-saturated",
  unreachable: "status-saturated",
  absent: "status-saturated",
};

const toneClass = (state: LocalRepositoryState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

interface GitSummaryProps {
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
  hasRemote: boolean;
  /** Where it pushes, when it has somewhere — the header links to it. */
  remote: RemoteHome | undefined;
  unpushed: number;
}

interface ActionRowProps {
  icon: ReactNode;
  /**
   * Paint it as what it destroys.
   *
   * The trash sat in the same grey as Push and Publish, which made the one
   * irreversible control on the row the least distinguishable thing on it —
   * and a colour is the cue somebody reads BEFORE the pointer arrives, unlike
   * the dialog behind it.
   */
  tone?: "destructive";
  /**
   * Present but unavailable, with the reason as its label.
   *
   * Rows that lost their trash entirely went ragged, and an absent control
   * teaches nothing — a greyed one with `Cannot delete the default branch` on
   * hover answers the question the missing one raised.
   */
  disabled?: boolean;
  /**
   * The full phrase, because the icon is the only visible label.
   *
   * Carried as both `aria-label` and `title`: read aloud for anyone who cannot
   * see it, and on hover for anyone who can but does not recognise the glyph.
   */
  label: string;
  onClick?: (() => void) | undefined;
}

interface BranchListProps {
  branch: string;
  branches: string[];
  /** The repository's default branch — the one an address with no query means. */
  fallback: string;
  changes: FileChange[];
  onSwitch: (name: string) => void;
  onDelete: (name: string) => void;
}

interface DeleteBranchProps {
  name: string;
  onDelete: (name: string) => void;
  /** What stops it, shown on the disabled control. `undefined` means it may go. */
  refusal: string | undefined;
}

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
  const [isPinned, setIsPinned] = useState(false);
  /*
   * The branch list, closed on every open.
   *
   * It expands the panel, and a panel that reopens taller than it was left is
   * one that remembers a disclosure nobody asked it to remember. Reset in
   * `onPinnedChange` rather than tracked here, since a hover peek is not an
   * interaction that should collapse anything.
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
  const onPeek = () => {
    setIsOpen(true);
  };

  const onLeave = () => {
    if (!isPinned) setIsOpen(false);
  };

  /**
   * A press keeps it up, so the panel can be used rather than only read.
   *
   * It OPENS as well as pins, which the first version did not: pinning only
   * recorded the intent and left `onMouseEnter` as the one thing that could
   * open anything, so a press on a closed panel did nothing at all.
   */
  const onPinnedChange = () => {
    if (isPinned) {
      setIsPinned(false);
      setIsOpen(false);
      setIsListOpen(false);
      return;
    }

    setIsPinned(true);
    setIsOpen(true);
  };

  const onOpenChange = (open: boolean, details: { reason: string | undefined }) => {
    if (open) return;
    if (details.reason === "trigger-press" || details.reason === "trigger-hover") return;

    setIsOpen(false);
    setIsPinned(false);
    setIsListOpen(false);
  };

  const toAddress = useBranchAddress();

  /** A commit lands and the panel has said what it was for. */
  const onCommitted = () => {
    setIsOpen(false);
    setIsPinned(false);
  };

  if (!repository) return null;

  const { state, failure, changes, branch, branches, unpushed, hasRemote } = repository.snapshot;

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
            aria-label={`${LABEL[state]} — ${branch}`}
            onClick={onPinnedChange}
            onMouseEnter={onPeek}
            onMouseLeave={onLeave}
            onFocus={onPeek}
            onBlur={onLeave}
          />
        }
      >
        {/*
          **The icon says what KIND of repository this is; the colour says
          whether anything is at risk.** Separate channels is what solves `No
          remote`, which is a permanent property rather than an alarm — painting
          it red for the life of every local design is an indicator always lit,
          which `docs/DESIGN.md` rules out and nobody reads by the time it means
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
        {unpushed > 0 && <span>↑{unpushed}</span>}
      </PopoverTrigger>

      {/*
        The same panel, expanded — not a second one.

        Hover and press anchor to the same corner, wear the same shell and open
        with the same summary, so pressing reads as the compact version growing
        rather than as one surface being swapped for another. What the press
        adds is everything you can DO; what both always say is where the
        repository stands. `docs/MILESTONE-38.5.md`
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
        <GitSummary
          branch={branch}
          changes={changes}
          state={state}
          failure={failure}
          hasRemote={hasRemote}
          remote={repository.home.remote}
          unpushed={unpushed}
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
 * The paths are behind a press now, so without this a reader would have to open
 * a form to learn what a `*` is about. A few paths and then a count: a hover
 * panel that grows with the working tree has stopped being a summary.
 */
function GitSummary({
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
  hasRemote,
  remote,
  unpushed,
}: GitSummaryProps) {
  return (
    <div className="flex flex-col">
      {/*
        A title, and the state beside it.

        The panel had neither, and both gaps were the same gap: a reader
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

        `Repository` above `Dovalization/test-kzkt-repo` is a label above the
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
                  is something here that exists nowhere else. `docs/DESIGN.md`
                */
                unpushed > 0 || changes.length > 0
                  ? TEXT_TONE["status-queueing"]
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
              className="cursor-pointer font-mono"
              render={
                <button
                  type="button"
                  onClick={onToggleBranches}
                  aria-expanded={isListOpen}
                  title="Branches"
                />
              }
            >
              <GitBranch aria-hidden data-icon="inline-start" />
              {branch}
              {changes.length > 0 && "*"}
              <ChevronDown
                aria-hidden
                data-icon="inline-end"
                className={cn(
                  "text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                  isListOpen && "rotate-180",
                )}
              />
            </Badge>
          ) : (
            <Badge variant="outline" className="font-mono">
              <GitBranch aria-hidden data-icon="inline-start" />
              {branch}
              {changes.length > 0 && "*"}
            </Badge>
          )}

          {/*
            `↑N` is on the status-bar item this hangs off as well, and it is
            repeated here on purpose: the item says a number, and this says what
            the number is about, beside the branch it counts commits on.
          */}
          {hasRemote && unpushed > 0 && (
            <span
              title={`${unpushed === 1 ? "1 commit" : `${unpushed.toString()} commits`} not pushed`}
              className="font-mono text-muted-foreground"
            >
              ↑{unpushed}
            </span>
          )}

          {/*
            Every action on the branch's own line: four icons take less room
            than the row of labels they replaced, and one line is the whole
            panel when there is nothing to commit.
          */}
          <span className="ml-auto flex items-center gap-0.5">
            {branchActions}
            {remoteActions}
          </span>
        </div>

        {isListOpen && (
          <BranchList
            branch={branch}
            branches={branches}
            fallback={fallback}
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
 * One action, as an icon.
 *
 * Small and quiet until hovered, because these sit on the same line as the
 * branch name and a row of lit buttons would out-shout the thing they are
 * about.
 */
function ActionRow({ icon, label, onClick, tone, disabled }: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "focus-ring flex size-6 items-center justify-center rounded-sm transition-colors focus-visible:ring-inset",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
        disabled ? "text-muted-foreground" : "cursor-pointer",
        !disabled &&
          (tone === "destructive"
            ? "text-destructive hover:bg-destructive/10"
            : "text-muted-foreground hover:bg-accent hover:text-foreground"),
      )}
    >
      {icon}
    </button>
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
  const [isPushing, setIsPushing] = useState(false);
  const { branch, unpushed, hasRemote } = repository.snapshot;

  const onPush = () => {
    setIsPushing(true);
    void repository
      .push()
      .catch(() => {
        toast.add({ title: "Could not push" });
      })
      .finally(() => {
        setIsPushing(false);
      });
  };

  /**
   * Hand the bundle over as a file.
   *
   * A blob URL and a synthetic click, because there is no server to fetch it
   * from — the bytes were assembled in this tab and never left it, which is the
   * whole point of an escape hatch that works when nothing else does. Revoked
   * immediately: the download has already started by the time the click
   * returns, and an unrevoked blob URL pins its bytes for the life of the
   * document.
   */
  const onDownloadBundle = () => {
    void repository.bundle().then((bytes) => {
      if (bytes === undefined) {
        toast.add({ title: "Nothing to bundle yet", description: "Commit something first." });
        return;
      }

      const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${branch}.bundle`;
      link.click();
      URL.revokeObjectURL(url);
    });
  };

  return (
    <div className="flex items-center gap-0.5">
      {/*
        Offered only when there is something committed that has not travelled,
        and gated on there being anywhere to push.

        Not a second way to do what Commit already does — `Commit` commits AND
        pushes, deliberately, because a local commit nobody pushed is work that
        lives in one browser. This is the other half: work already committed
        that did not get there. A repository with no remote counts its commits
        as unpushed — true, and exactly why offering to send them would be a
        control that does nothing. Publishing is what gives them somewhere.
      */}
      {hasRemote && unpushed > 0 && (
        <ActionRow
          icon={<ArrowUp className="size-3.5" />}
          label={
            isPushing
              ? "Pushing…"
              : `Push ${unpushed === 1 ? "1 commit" : `${unpushed.toString()} commits`}`
          }
          onClick={onPush}
        />
      )}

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

      <ActionRow
        icon={<Package className="size-3.5" />}
        label="Download bundle"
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
 * a reader who is going to compare it by eye.
 */
export function CommitItem() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { remoteSha } = repository.snapshot;
  if (remoteSha === "") return null;

  return <StatusItem className="text-muted-foreground-subtle">@{remoteSha.slice(0, 7)}</StatusItem>;
}

/**
 * Every branch, with the two things you can do to one that is not this one.
 *
 * **Switching and deleting share a list because they share a question** — which
 * branch — and asking it twice, once in a picker and once in a confirm, is the
 * step that makes a delete feel like a form. Here the row IS the answer.
 *
 * **The confirm is a `DestructiveDialog`, and the objection to it was wrong.**
 * Two presses in the row shipped first, on the argument that a dialog launched
 * from a popover would be dismissed by the press that opened it. `PublishDialog`
 * had been doing exactly that from this same panel the whole time: the popover
 * closes and the dialog stays, which is the correct outcome rather than the
 * failure predicted. What the row-confirm actually was is a weaker guard —
 * unlabelled, one pointer-width from the trash it replaces, and gone in a
 * moment — for an action that can destroy commits nothing else has.
 *
 * **And it takes a `confirmPhrase`**, which the first version argued against on
 * the grounds that a branch is usually recoverable. It is not, here. A design's
 * branches live in ONE browser until somebody pushes them, so a local branch's
 * commits routinely exist nowhere else — which is the "nothing to come back to"
 * test the prop documents, met exactly. The name has to be typed, and it is the
 * name rather than a fixed word for the reason `dialog.tsx` gives: `DELETE`
 * becomes muscle memory, and a branch name cannot be typed without looking at
 * which row you are on.
 *
 * See `branches.ts` for why this does not refuse an unmerged branch the way
 * `git branch -d` does — the guard is here instead.
 */
function BranchList({ branch, branches, changes, fallback, onSwitch, onDelete }: BranchListProps) {
  const isDirty = changes.length > 0;

  return (
    <ul className="flex flex-col border-t border-border pt-1">
      {branches.map((each) => {
        const isCurrent = each === branch;

        return (
          <li key={each} className="flex items-center gap-1">
            {/*
              The selected branch is painted, not ticked.

              A check in a reserved column cost every row the width of an icon
              to mark one of them, and the mark was the smallest thing on the
              line. Colour reads at a glance and needs no column — and it says
              "you are here" the way a selected row does everywhere else, so
              nothing has to be learned.
            */}
            <button
              type="button"
              disabled={isCurrent || isDirty}
              onClick={() => {
                onSwitch(each);
              }}
              title={
                isCurrent
                  ? "Already on this branch"
                  : isDirty
                    ? "Commit first — moving branches rewrites these files, the way git checkout does."
                    : `Switch to ${each}`
              }
              className={cn(
                "focus-ring flex min-w-0 flex-1 cursor-pointer items-center rounded-sm px-1.5 py-1 font-mono text-2xs focus-visible:ring-inset disabled:cursor-default",
                isCurrent
                  ? "bg-accent text-foreground disabled:hover:bg-accent"
                  : "text-muted-foreground hover:bg-accent/40 hover:text-foreground disabled:hover:bg-transparent",
              )}
            >
              <span className="truncate">{each}</span>
            </button>

            {/*
              Every row keeps its trash, and two of them cannot use it.
              Dropping the control left ragged rows and answered nothing; the
              reason travels as the label instead.
            */}
            <DeleteBranch
              name={each}
              onDelete={onDelete}
              refusal={whyNotDelete(each, branch, fallback)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Why this branch cannot be deleted, or `undefined` if it can.
 *
 * **The current branch** is git's own refusal and for git's reason: deleting
 * the ref HEAD points at leaves a repository with no branch and a working tree
 * still full of its files. `branches.ts` enforces it; this is the same rule
 * said before the click.
 *
 * **The default branch** is this app's, and it closes a break rather than
 * expressing taste: omitting `?branch=` resolves to `main`, so a repository
 * without one has a default address that opens nothing. Deleting it was
 * allowed from any other branch until this existed.
 */
const whyNotDelete = (name: string, current: string, fallback: string): string | undefined => {
  if (name === current) return "Switch to another branch to delete this one";
  if (name === fallback) return `Cannot delete ${name} — it is the default branch`;
  return undefined;
};

/**
 * The guard on a branch, which is the same one every irreversible row here has.
 *
 * Named rather than inlined because `DestructiveDialog` takes eight props and
 * a row that carries them inline stops being readable as a row.
 */
function DeleteBranch({ name, onDelete, refusal }: DeleteBranchProps) {
  const onConfirm = () => {
    onDelete(name);
  };

  if (refusal !== undefined) {
    return (
      <ActionRow
        icon={<Trash2 className="size-3" />}
        label={refusal}
        disabled
        onClick={undefined}
      />
    );
  }

  return (
    <DestructiveDialog
      trigger={
        <ActionRow
          icon={<Trash2 className="size-3" />}
          label={`Delete ${name}`}
          tone="destructive"
        />
      }
      title="Delete this branch?"
      subject={{ icon: <GitBranch aria-hidden className="size-4" />, name }}
      consequences={
        <>
          Any commits only <span className="font-mono">{name}</span> has go with it. Commits it
          shares with another branch stay, and anything already pushed is still on the remote.
        </>
      }
      confirmPhrase={name}
      confirmLabel="Delete branch"
      pendingLabel="Deleting…"
      onConfirm={onConfirm}
    />
  );
}
