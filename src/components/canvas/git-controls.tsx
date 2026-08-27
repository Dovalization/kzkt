"use client";

import { useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import {
  ArrowDown,
  ArrowUp,
  CloudUpload,
  GitBranch,
  GitBranchPlus,
  GitCommitVertical,
  HardDrive,
  Package,
  TriangleAlert,
} from "lucide-react";

import { StatusItem } from "@/components/canvas/status-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { PublishDialog } from "@/components/workspace/publish-dialog";
import { commitMessage, toBranchName } from "@/git-provider/commit-message";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";
import { needsAttention } from "@/workspace/local-repository-state";

import { useRepositoryBinding } from "./design-provider";

import type { BoundRepository } from "./design-provider";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { Tone } from "@/shared/lib/colours";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";
import type { ChangeKind, FileChange } from "@/workspace/status";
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

const CHANGE_MARK: Record<ChangeKind, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

const CHANGE_TONE: Record<ChangeKind, string> = {
  added: "text-status-healthy",
  modified: "text-status-queueing",
  deleted: "text-destructive",
};

interface GitSummaryProps {
  /**
   * The actions, split across the two lines by what they are about.
   *
   * Branching belongs beside the branch; publishing, pushing and taking a copy
   * away belong beside the line that says where the work lives. A single row of
   * four icons made a reader match each one to a subject; two rows of two do it
   * for them.
   */
  branchActions: ReactNode;
  remoteActions: ReactNode;
  branch: string;
  /** Every branch this repository has, so the name itself can switch. */
  branches: string[];
  onSwitch: (name: string) => void;
  changes: FileChange[];
  state: LocalRepositoryState;
  failure: string | undefined;
  hasRemote: boolean;
  unpushed: number;
}

interface ActionRowProps {
  icon: ReactNode;
  /**
   * The full phrase, because the icon is the only visible label.
   *
   * Carried as both `aria-label` and `title`: read aloud for anyone who cannot
   * see it, and on hover for anyone who can but does not recognise the glyph.
   */
  label: string;
  onClick?: (() => void) | undefined;
}

interface CommitFormProps {
  repository: BoundRepository;
  onCommitted: () => void;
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
  };

  /** A commit lands and the panel has said what it was for. */
  const onCommitted = () => {
    setIsOpen(false);
    setIsPinned(false);
  };

  if (!repository) return null;

  const { state, failure, changes, branch, branches, unpushed, hasRemote } = repository.snapshot;

  const onSwitch = (name: string) => {
    void repository.switchTo(name).catch(() => {
      toast.add({ title: `Could not switch to ${name}` });
    });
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
        aria-label="Git"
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
          unpushed={unpushed}
          branches={branches}
          onSwitch={onSwitch}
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
  onSwitch,
  changes,
  state,
  failure,
  hasRemote,
  unpushed,
}: GitSummaryProps) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2">
      {/*
        No word for a clean tree, because the absence of a list is the word.

        This said "Clean" on its own line, then inline before the branch, and
        neither earned the space: a `*` on the branch and a list below it
        already answer "is there anything", and a panel that states the negative
        case out loud is a panel that says something every time it has nothing
        to say.
      */}
      <div className="flex items-center gap-1.5 text-xs">
        <GitBranch aria-hidden className="size-3 text-muted-foreground" />

        {/*
          The name IS the switcher, when there is anywhere to switch to.

          It was a labelled `<select>` in a row of its own, which does not fit a
          line of icons — and a branch name that opens the branch list is the
          shape an editor already taught. Offered only with a clean tree:
          `checkoutBranch` overwrites uncommitted work exactly as `git checkout`
          does, so the honest place to stop somebody is before they ask, with
          the reason on the control. `branches.ts` records why it is not
          softened.
        */}
        {branches.length > 1 ? (
          <>
            <label htmlFor="git-branch" className="sr-only">
              Switch branch
            </label>
            <select
              id="git-branch"
              value={branch}
              disabled={changes.length > 0}
              onChange={(event) => {
                onSwitch(event.target.value);
              }}
              className="focus-ring -mx-1 cursor-pointer rounded-sm bg-transparent px-1 font-mono text-xs disabled:cursor-not-allowed disabled:opacity-70"
              title={
                changes.length > 0
                  ? "Commit first — moving branches rewrites these files, the way git checkout does."
                  : "Switch branch"
              }
            >
              {branches.map((each) => (
                <option key={each} value={each}>
                  {each}
                </option>
              ))}
            </select>
            {changes.length > 0 && <span className="font-mono">*</span>}
          </>
        ) : (
          <span className="font-mono">
            {branch}
            {changes.length > 0 && "*"}
          </span>
        )}
        <span className="ml-auto">{branchActions}</span>
      </div>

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

      {/*
        Said once, and short.

        `↑N` is already on the item this hangs off, so repeating it here would
        be the third place the same number appears. What the trigger cannot say
        is whether anything else has a copy — a disc icon is a shape somebody
        has to have learned — so that is the line worth spending.

        Toned by risk rather than by condition: having no remote is permanent,
        and a permanent amber is an indicator nobody reads by the time it
        matters. `docs/DESIGN.md`
      */}
      <div className="flex items-center gap-1.5 text-xs">
        {!hasRemote && (
          <span
            className={cn(
              "flex items-center gap-1.5",
              unpushed > 0 || changes.length > 0
                ? TEXT_TONE["status-queueing"]
                : "text-muted-foreground",
            )}
          >
            <HardDrive aria-hidden className="size-3" />
            Local only
          </span>
        )}

        {hasRemote && unpushed > 0 && (
          <span className="text-muted-foreground">
            {unpushed === 1 ? "1 commit" : `${unpushed.toString()} commits`} not pushed
          </span>
        )}

        <span className="ml-auto">{remoteActions}</span>
      </div>

      {/* The provider's own words. "Cannot reach the repository" sends people to
          a server log; "Resource not accessible by integration" sends them to
          the App's permissions, which is where the answer is. */}
      {failure && (
        <p className={cn("text-xs", needsAttention(state) && TEXT_TONE["status-saturated"])}>
          {failure}
        </p>
      )}
    </div>
  );
}

/**
 * What is about to be committed, and what to call it.
 *
 * The paths are NAMED rather than counted — "3 changes" is a number somebody
 * has to trust; a list is one they can check. It is also the only place the
 * working tree is visible at all, since everywhere else in this app a design is
 * a picture.
 */
function CommitForm({ repository, onCommitted }: CommitFormProps) {
  /*
   * The draft as its two parts, which is how it is edited and how it is
   * displayed. `commitMessage` is the only thing that knows git joins them with
   * a blank line, and it is called once, at the moment a commit needs one
   * string. Nobody typing into a box has to know that convention exists.
   */
  const [draft, setDraft] = useState<DraftMessage | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);

  const { state, changes, branch, hasRemote } = repository.snapshot;
  const message = draft ?? repository.draftMessage();

  const onCommit = () => {
    setIsCommitting(true);
    void repository
      .commit(commitMessage(message))
      .then(() => {
        setDraft(null);
        onCommitted();
      })
      .catch(() => {
        toast.add({ title: "Could not commit" });
      })
      .finally(() => {
        setIsCommitting(false);
      });
  };

  if (state === "absent") {
    return (
      <p className="text-sm leading-snug text-muted-foreground">
        <span className="font-mono">{branch}</span> does not hold this design. History lists the
        branches that do.
      </p>
    );
  }

  // Nothing to say when there is nothing to commit: the summary above already
  // lists the paths, and an absent list is the answer. A line repeating it was
  // the prose this panel exists to have removed.
  if (changes.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-0.5 font-mono text-xs text-muted-foreground">
        {changes.map((change) => (
          <li key={change.path} className="flex items-center gap-2">
            <span aria-hidden className={CHANGE_TONE[change.kind]}>
              {CHANGE_MARK[change.kind]}
            </span>
            <span className="truncate">{change.path}</span>
            <span className="sr-only">{change.kind}</span>
          </li>
        ))}
      </ul>

      {/*
        Two fields, not one.

        A commit message is a subject and a body, and git joins them with a
        blank line — a convention that belongs in `commitMessage` rather than in
        a box somebody types into. The first build put the joined string in one
        control, where the blank line was invisible and one keystroke from gone:
        the draft rendered as "2 changes- moved node- scaled to 2".
      */}
      <Input
        value={message.subject}
        onChange={(event) => {
          setDraft({ subject: event.target.value, body: message.body });
        }}
        aria-label="Commit message"
        // Drafted from the command log rather than blank, which is possible
        // only because commands are semantic — see `commit-message.ts`.
        placeholder="What changed"
      />

      <Textarea
        value={message.body}
        onChange={(event) => {
          setDraft({ subject: message.subject, body: event.target.value });
        }}
        rows={3}
        aria-label="Details"
        placeholder="Details (optional)"
        className="font-mono text-sm"
      />

      <Button
        size="sm"
        onClick={onCommit}
        isPending={isCommitting}
        pendingLabel="Committing…"
        title={
          hasRemote
            ? `Commits on ${branch} and pushes it.`
            : `Commits on ${branch} — this repository has no remote, so it stays here.`
        }
      >
        <GitCommitVertical aria-hidden data-icon="inline-start" />
        Commit on {branch}
      </Button>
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
function ActionRow({ icon, label, onClick }: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="focus-ring flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-inset"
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
 */
function BranchActions({ repository }: { repository: BoundRepository }) {
  /**
   * Named from the commit message, which is the only description that exists.
   *
   * A prompt would be the obvious alternative and is the wrong one here: the
   * subject somebody has already typed says what they are about to do, and
   * asking again for the same words in a different box is a step that teaches
   * nothing. An empty subject falls back to a name git will accept.
   */
  const onStartBranch = () => {
    const name = toBranchName(repository.draftMessage().subject);
    void repository.startBranch(name).catch(() => {
      toast.add({ title: `Could not start ${name}` });
    });
  };

  return (
    <ActionRow
      icon={<GitBranchPlus className="size-3.5" />}
      label="Start a branch"
      onClick={onStartBranch}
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
