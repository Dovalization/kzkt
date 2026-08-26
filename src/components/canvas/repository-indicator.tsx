"use client";

import { useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import { ArrowDown, ArrowUp, GitBranch, HardDrive, TriangleAlert } from "lucide-react";

import { useRepositoryBinding } from "@/components/canvas/design-provider";
import { StatusItem } from "@/components/canvas/status-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { PublishDialog } from "@/components/workspace/publish-dialog";
import { commitMessage } from "@/git-provider/commit-message";
import { TEXT_TONE } from "@/shared/lib/colours";
import { needsAttention } from "@/workspace/local-repository-state";

import type { DraftMessage } from "@/git-provider/commit-message";
import type { Tone } from "@/shared/lib/colours";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";
import type { ChangeKind } from "@/workspace/status";

/**
 * Where this design stands with its repository, and the controls that settle it.
 *
 * **Three items in an editor's status bar**, and the shape is borrowed on
 * purpose: the branch with a `*` when the tree is dirty, an arrow with a count
 * when work has not travelled, and — only when something is actually wrong —
 * the words to say what. Anyone who has used an editor reads the first two
 * without being told. `docs/MILESTONE-33.md`
 *
 * **It was a sentence in the header, and the sentence said less.** "Only on
 * this device" is seven states collapsed into one label, so the two axes Phase
 * 32 split apart — is it committed, has it travelled — arrived back at the
 * reader fused: a design with uncommitted edits AND an unpushed commit read as
 * "Uncommitted" and the unpushed commit was invisible behind it. A `*` and an
 * `↑1` are two marks for two facts, in the space the sentence took.
 *
 * The word survives for the two states that need it. `needsAttention` is the
 * existing answer to which those are, and everything below it stays quiet —
 * `docs/DESIGN.md`'s "advisory must not nag", applied to the chrome.
 *
 * Absent entirely for a design that lives in Postgres — `useRepositoryBinding`
 * answers `null` there, which is invariant 12's interim clause showing up as a
 * component that does not render rather than as a rule somebody remembers.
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

/**
 * The ramp, borrowed rather than invented: the same tokens a node's status
 * wears, because "this needs attention" is one idea and the app should say it
 * one way.
 *
 * `undefined` for `uncommitted`, which inherits the button's own colour: that
 * is the ordinary condition of editing and the work is on a disk, so painting
 * it would put a coloured mark on screen for most of every session — and an
 * indicator that is always lit is one nobody reads when it finally means
 * something.
 *
 * **`unpushed` IS painted, and dimly on purpose.** It is the state the
 * milestone's risk section is about — a browser can evict storage, and the
 * account does not carry the work — so it must never be silent. It is still not
 * `needsAttention`: a normal step on the way, shown rather than warned about.
 */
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

/**
 * A branch name git will take, from whatever somebody typed.
 *
 * git refuses spaces, `..`, `~`, `^`, `:` and a trailing `.lock`, and refusing
 * on its behalf with an error message teaches nobody anything — so the subject
 * becomes a name the same way a design title becomes a file name
 * (`git-provider/design-path.ts`), and for the same reason.
 */
const toBranchName = (subject: string): string => {
  const slug = subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return slug === "" ? "work" : slug;
};

/** `git status`'s own letters, which a reader of a diff already knows. */
const CHANGE_MARK: Record<ChangeKind, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

const CHANGE_TONE: Record<ChangeKind, string> = {
  added: TEXT_TONE["status-idle"],
  modified: TEXT_TONE["status-queueing"],
  deleted: TEXT_TONE["status-saturated"],
};

const toneClass = (state: LocalRepositoryState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

interface TravelStateProps {
  state: LocalRepositoryState;
  unpushed: number;
  isPushing: boolean;
  onPush: () => void;
  /** What went wrong, in the provider's own words. Shown on hover. */
  failure: string | undefined;
  /** Whether there is anywhere to push at all. */
  hasRemote: boolean;
}

export function RepositoryIndicator() {
  const repository = useRepositoryBinding();
  /*
   * The draft as its two parts, which is how it is edited and how it is
   * displayed. `commitMessage` is the only thing that knows git joins them with
   * a blank line, and it is called once, at the moment a commit needs one
   * string. Nobody typing into a box has to know that convention exists.
   */
  const [draft, setDraft] = useState<DraftMessage | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isPushing, setIsPushing] = useState(false);

  if (!repository) return null;

  const { state, failure, changes, branches, branch, unpushed, hasRemote, designOn } =
    repository.snapshot;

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
  /**
   * Named from the commit message, which is the only description that exists.
   *
   * A prompt would be the obvious alternative and is the wrong one here: the
   * subject somebody has already typed says what they are about to do, and
   * asking again for the same words in a different box is a step that teaches
   * nothing. An empty subject falls back to a name git will accept.
   */
  const onStartBranch = () => {
    const name = toBranchName(draft?.subject ?? "");
    void repository.startBranch(name).catch(() => {
      toast.add({ title: `Could not start ${name}` });
    });
  };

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

  /** Opening drafts the message; closing throws the draft away. */
  const toggle = (next: boolean) => {
    setDraft(next ? repository.draftMessage() : null);
  };

  const onCommit = () => {
    void commit().catch(() => {
      toast.add({ title: "That commit could not be pushed" });
    });
  };

  const commit = async () => {
    if (draft === null) return;
    setIsCommitting(true);
    try {
      await repository.commit(commitMessage(draft));
      setDraft(null);
    } finally {
      setIsCommitting(false);
    }
  };

  /**
   * Send what is already committed, without asking for a message.
   *
   * The action that had nowhere to be until now: committing was the only caller
   * of the write path, and it returns early when there is nothing to commit —
   * so a push that failed could be retried only by inventing an edit.
   */
  const onPush = () => {
    setIsPushing(true);
    void repository
      .push()
      .catch(() => {
        toast.add({ title: "That push could not be made" });
      })
      .finally(() => {
        setIsPushing(false);
      });
  };

  return (
    <Popover open={draft !== null} onOpenChange={toggle}>
      {/*
        The branch, with a `*` for a tree that differs from its last commit.

        Not a word, and not a count: an editor has taught everyone this mark
        already, and the whole of what it says is "there is something here you
        have not committed" — which is exactly the state's own meaning. Pressing
        it opens the thing that resolves it.
      */}
      <PopoverTrigger
        render={<StatusItem aria-label={`${LABEL[state]} — ${branch}`} onClick={() => undefined} />}
      >
        <GitBranch aria-hidden className="size-3.5 text-muted-foreground" />
        <span>
          {branch}
          {changes.length > 0 && "*"}
        </span>
      </PopoverTrigger>

      <TravelState
        state={state}
        unpushed={unpushed}
        onPush={onPush}
        isPushing={isPushing}
        failure={failure}
        hasRemote={hasRemote}
      />

      {/* Named for the same reason `legend-popover` is: Base UI renders a
          `role="dialog"`, and axe fails one with no accessible name. Caught
          by the story suite rather than by review. */}
      <PopoverContent aria-label="Commit" align="start" className="flex w-80 flex-col gap-2 p-3">
        {/*
          A design that is not on this branch gets the offer instead of the
          form.

          There is nothing to commit — the file is not there — so showing the
          message fields would invite writing one for a change that cannot be
          made. `switchTo` already exists, which is what lets this be a control
          rather than a sentence saying where to go. `docs/MILESTONE-37.md`
        */}
        {state === "absent" ? (
          <>
            <p className="text-sm font-medium">Not on this branch</p>
            <p className="text-sm leading-snug text-muted-foreground">
              <span className="font-mono">{branch}</span> does not hold this design. A repository
              holds many designs, and a branch is a different set of them.
            </p>
            {designOn.length === 0 ? (
              <p className="text-sm leading-snug text-muted-foreground">
                No branch here holds it either — it exists on the remote, and this copy has not
                fetched a branch that has it.
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                <p className="text-sm leading-snug text-muted-foreground">
                  {designOn.length === 1 ? "It is on:" : "It is on these branches:"}
                </p>
                {designOn.map((each) => (
                  <Button
                    key={each}
                    variant="outline"
                    size="sm"
                    disabled={changes.length > 0}
                    onClick={() => void repository.switchTo(each)}
                  >
                    <GitBranch aria-hidden data-icon="inline-start" />
                    <span className="font-mono">{each}</span>
                  </Button>
                ))}
                {changes.length > 0 && (
                  <p className="text-xs leading-snug text-muted-foreground">
                    Commit first — moving branches rewrites these files, the way{" "}
                    <span className="font-mono">git checkout</span> does.
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-sm font-medium">Commit</p>
            <p className="text-sm leading-snug text-muted-foreground">
              Commits everything now, under a message you write, on{" "}
              <span className="font-mono">{branch}</span>
              {hasRemote
                ? " and pushes it."
                : " — this repository has no remote, so it stays here."}
            </p>

            {/*
          Switching is offered only with a clean tree, and that is the guard
          rather than a dialog.

          `checkoutBranch` overwrites uncommitted work exactly as `git checkout`
          does — `branches.ts` records why it does not soften that — so the
          honest place to stop somebody is before they ask, with the reason
          visible. A confirm dialog would put the decision after the surprise.
        */}
            {branches.length > 1 && (
              <div className="flex flex-col gap-1">
                <label htmlFor="branch" className="text-xs text-muted-foreground">
                  Branch
                </label>
                <select
                  id="branch"
                  value={branch}
                  disabled={changes.length > 0}
                  onChange={(event) => void repository.switchTo(event.target.value)}
                  className="h-8 rounded-lg border border-input bg-transparent px-2 font-mono text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                >
                  {branches.map((each) => (
                    <option key={each} value={each}>
                      {each}
                    </option>
                  ))}
                </select>
                {changes.length > 0 && (
                  <p className="text-xs leading-snug text-muted-foreground">
                    Commit first — moving branches rewrites these files, the way{" "}
                    <span className="font-mono">git checkout</span> does.
                  </p>
                )}
              </div>
            )}

            {/* What the provider actually said, where somebody can read it. A
            failure that only says "cannot reach the repository" sends people to
            the server log; "Resource not accessible by integration" sends them
            to the App's permissions, which is where the answer is.

            Red for `unreachable` alone, rather than for anything with a reason
            attached. A branch that moved and a copy with nowhere to push both
            arrive here with a sentence to read and a commit that LANDED —
            calling either one a failed commit says the wrong thing twice. */}
            {failure &&
              (state === "unreachable" ? (
                <p className="text-sm leading-snug text-destructive">
                  The last commit failed: {failure}
                </p>
              ) : (
                <p className="text-sm leading-snug text-muted-foreground">{failure}</p>
              ))}

            {/*
          Two fields, not one.
          
          A commit message is a subject and a body, and git joins them with a
          blank line — a convention that belongs in `commitMessage` rather than
          in a box somebody types into. The first build put the joined string in
          one control, where the blank line was invisible and one keystroke from
          gone: the draft rendered as "2 changes- moved node- scaled to 2".
        */}
            <Input
              value={draft?.subject ?? ""}
              onChange={(event) =>
                setDraft({ subject: event.target.value, body: draft?.body ?? "" })
              }
              aria-label="Commit message"
              // Drafted from the command log rather than blank, which is possible
              // only because commands are semantic — see `commit-message.ts`.
              placeholder="What changed"
            />

            <Textarea
              value={draft?.body ?? ""}
              onChange={(event) =>
                setDraft({ subject: draft?.subject ?? "", body: event.target.value })
              }
              rows={3}
              aria-label="Details"
              placeholder="Details (optional)"
              className="font-mono text-sm"
            />

            {/*
          What is about to be committed, named rather than counted.

          "3 changes" is a number somebody has to trust; a list of paths is one
          they can check. It is also the only place the working tree is visible
          at all — everywhere else in this app a design is a picture.
        */}
            {changes.length > 0 && (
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
            )}

            <Button
              size="sm"
              onClick={onCommit}
              isPending={isCommitting}
              pendingLabel="Committing…"
            >
              Commit
            </Button>

            {/*
          Offered only when there is something committed that has not travelled.

          It is not a second way to do what the button above already does —
          `Commit` commits AND pushes, deliberately, because a local commit
          nobody pushed is work that lives in one browser. This is the other
          half of that: work that is already committed and did not get there.
        */}
            {/*
          Gated on there being anywhere to push, not only on there being
          something. A repository with no remote counts its commits as unpushed
          — they are here and nowhere else, which is exactly true — and offering
          to send them would be a control that does nothing. Publishing is the
          one below, and it is what gives them somewhere to go.
        */}
            {hasRemote && unpushed > 0 && (
              <div className="flex flex-col gap-1 border-t border-border/60 pt-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onPush}
                  isPending={isPushing}
                  pendingLabel="Pushing…"
                >
                  Push {unpushed === 1 ? "1 commit" : `${unpushed.toString()} commits`}
                </Button>
                <p className="text-xs leading-snug text-muted-foreground">
                  {unpushed === 1 ? "One commit is" : `${unpushed.toString()} commits are`} here and
                  nowhere else. A browser can clear its storage.
                </p>
              </div>
            )}

            {/*
          A branch carries uncommitted work with it, which is what somebody
          means by "actually, not on main" — so unlike switching, this is
          offered whatever the tree looks like.
        */}
            <div className="mt-1 flex flex-col gap-1 border-t border-border/60 pt-3">
              <Button size="sm" variant="outline" onClick={onStartBranch}>
                Start a branch
              </Button>
            </div>

            {/*
          Somewhere to go, offered exactly where its absence is stated.

          Publishing is a push — the repository gets an origin and every commit
          replays under the message it was written with — so it belongs in the
          repository's own popover rather than on a settings page.
          `docs/MILESTONE-33.md`
        */}
            {!hasRemote && (
              <div className="flex flex-col gap-1 border-t border-border/60 pt-3">
                <PublishDialog
                  workspaceId={repository.home.workspaceId}
                  repositoryId={repository.home.repositoryId}
                  design={toDesignName(repository.home.designPath)}
                />
                <p className="text-xs leading-snug text-muted-foreground">
                  Sends every commit here to a repository KZKT is installed on, in order.
                </p>
              </div>
            )}

            {/*
          The escape hatch, and it belongs beside the commit rather than in a
          settings page: this is the repository's popover, and "take my work
          somewhere else" is a thing about this repository.
        */}
            <div className="flex flex-col gap-1 border-t border-border/60 pt-3">
              <Button size="sm" variant="outline" onClick={onDownloadBundle}>
                Download bundle
              </Button>
              <p className="text-xs leading-snug text-muted-foreground">
                Every branch and its history, in one file. `git clone` it anywhere — it needs no
                account and no network.
              </p>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Whether the work has travelled — the other half of the branch item.
 *
 * **Two facts, two marks.** `*` says the tree differs from its last commit;
 * this says the commits differ from the remote. They were one label before, so
 * a design with both read as "Uncommitted" and the unpushed commit was
 * invisible behind it. `docs/MILESTONE-33.md`
 *
 * **Silent when there is nothing to say**, which an editor's own sync item is
 * not — it shows a glyph permanently, and pressing it fetches. There is nothing
 * to fetch here that a refresh does not already bring, so a permanent control
 * would be chrome that looks like a control. `docs/DESIGN.md`'s rule about
 * advisories applies to the frame as much as to findings.
 *
 * The words come back for the two states somebody has to act on, and
 * `needsAttention` is where this codebase already decides which those are.
 */
function TravelState({ state, unpushed, isPushing, onPush, failure, hasRemote }: TravelStateProps) {
  /*
   * No remote is not a failed push, and it is not `unpushed` either.
   *
   * `unpushed` reads "committed here, and nowhere else", which is a step on the
   * way somewhere. With no remote there is no somewhere — clearing this
   * browser's storage takes the work with it — so it takes the loud tone and
   * the same mark the workspace surface uses, rather than an arrow pointing at
   * nothing.
   */
  if (!hasRemote) {
    return (
      <StatusItem
        className={TEXT_TONE["status-saturated"]}
        title="Nothing outside this browser has a copy of this."
      >
        <HardDrive aria-hidden className="size-3.5" />
        No remote
      </StatusItem>
    );
  }

  if (isPushing || state === "pushing") {
    return (
      <StatusItem className="text-muted-foreground">
        <Spinner aria-hidden className="size-3.5" />
        Pushing
      </StatusItem>
    );
  }

  return (
    <>
      {/*
        How much is here, and — separately — why it has not left.

        **Both, when both are true.** A push that fails leaves commits stranded
        AND a reason, and showing only the reason answers "what went wrong"
        while hiding "how much of my work is this about". They were one item
        until a story made the difference visible: after a failed push the bar
        said "Cannot reach the repository" and nothing said `1`.
      */}
      {unpushed > 0 && (
        <StatusItem
          onClick={onPush}
          className={toneClass(state)}
          aria-label={`Push ${unpushed.toString()} ${unpushed === 1 ? "commit" : "commits"}`}
        >
          <ArrowUp aria-hidden className="size-3.5" />
          {unpushed}
        </StatusItem>
      )}

      {state === "behind" && (
        <StatusItem className={toneClass(state)} aria-label="The branch moved on the remote">
          <ArrowDown aria-hidden className="size-3.5" />
        </StatusItem>
      )}

      {needsAttention(state) && (
        <StatusItem
          className={toneClass(state)}
          onClick={onPush}
          aria-label={LABEL[state]}
          // The detail on hover, the way an editor's status item carries it.
          // The panel has it too, and this is the version you get without
          // opening anything.
          {...(failure === undefined ? {} : { title: failure })}
        >
          <TriangleAlert aria-hidden className="size-3.5" />
          {LABEL[state]}
        </StatusItem>
      )}
    </>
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
