"use client";

import { useState } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import { GitBranch, MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { PublishDialog } from "@/components/workspace/publish-dialog";
import { commitMessage, toBranchName } from "@/git-provider/commit-message";

import { useRepositoryBinding } from "./design-provider";

import type { DraftMessage } from "@/git-provider/commit-message";
import type { ChangeKind } from "@/workspace/status";

/**
 * What the working tree holds that the last commit does not, and the one place
 * to do something about it.
 *
 * **The other half of the Commits tab, split where git splits.** Committed work
 * is in the log; uncommitted work is here. That is the two-tab shape
 * `docs/MILESTONE-37.md`'s gate settled and could not have while this did not
 * exist — retiring the Timeline before it would have left uncommitted work with
 * no surface at all but the status bar's `*`. `docs/MILESTONE-38.5.md`
 *
 * **It arrived by moving rather than by being written.** All of this was a
 * popover hanging off a status-bar item, which is why
 * `repository-indicator.tsx` reached 641 lines: a status bar says how things
 * stand, so every control that had nowhere else to go ended up behind one of
 * its items. The arguments in the comments below travel with the code they were
 * written about.
 */

/** How a change reads at a glance, borrowing git's own letters. */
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

export function ChangesPanel() {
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

  const message = draft ?? repository.draftMessage();

  const onCommit = () => {
    setIsCommitting(true);
    void repository
      .commit(commitMessage(message))
      .then(() => {
        setDraft(null);
      })
      .catch(() => {
        toast.add({ title: "Could not commit" });
      })
      .finally(() => {
        setIsCommitting(false);
      });
  };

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
   * Named from the commit message, which is the only description that exists.
   *
   * A prompt would be the obvious alternative and is the wrong one here: the
   * subject somebody has already typed says what they are about to do, and
   * asking again for the same words in a different box is a step that teaches
   * nothing. An empty subject falls back to a name git will accept.
   */
  const onStartBranch = () => {
    const name = toBranchName(message.subject);
    void repository.startBranch(name).catch(() => {
      toast.add({ title: `Could not start ${name}` });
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

  /*
   * A design that is not on this branch gets the offer instead of the form.
   *
   * There is nothing to commit — the file is not there — so showing the message
   * fields would invite writing one for a change that cannot be made.
   * `switchTo` already exists, which is what lets this be a control rather than
   * a sentence saying where to go. `docs/MILESTONE-37.md`
   */
  if (state === "absent") {
    return (
      <div className="flex flex-col gap-2 px-3 py-3">
        <p className="text-sm font-medium">Not on this branch</p>
        <p className="max-w-prose text-sm leading-snug text-muted-foreground">
          <span className="font-mono">{branch}</span> does not hold this design. A repository holds
          many designs, and a branch is a different set of them.
        </p>

        {designOn.length === 0 ? (
          <p className="max-w-prose text-sm leading-snug text-muted-foreground">
            No branch here holds it either — it exists on the remote, and this copy has not fetched
            a branch that has it.
          </p>
        ) : (
          <div className="flex flex-col items-start gap-1">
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
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 overflow-y-auto px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {/*
          Switching is offered only with a clean tree, and that is the guard
          rather than a dialog.

          `checkoutBranch` overwrites uncommitted work exactly as `git checkout`
          does — `branches.ts` records why it does not soften that — so the
          honest place to stop somebody is before they ask, with the reason
          visible. A confirm dialog would put the decision after the surprise.
        */}
        <label htmlFor="branch" className="sr-only">
          Branch
        </label>
        <select
          id="branch"
          value={branch}
          disabled={changes.length > 0 || branches.length < 2}
          onChange={(event) => void repository.switchTo(event.target.value)}
          className="h-8 rounded-lg border border-input bg-transparent px-2 font-mono text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
        >
          {branches.map((each) => (
            <option key={each} value={each}>
              {each}
            </option>
          ))}
        </select>

        {/*
          A branch carries uncommitted work with it, which is what somebody
          means by "actually, not on main" — so unlike switching, this is
          offered whatever the tree looks like.
        */}
        <Button size="sm" variant="outline" onClick={onStartBranch}>
          Start a branch
        </Button>

        {/*
          Publish stays a control rather than joining the menu, and it is not a
          layout preference.

          **A `DropdownMenuItem render={<PublishDialog />}` hangs.** A menu item
          merges its props into whatever it is given, and what it was given is a
          Dialog root — the story suite stopped producing output at all rather
          than failing, which is how this was found. It is also the wrong shape:
          for a repository with no remote, publishing is THE action, and the
          menu is for things that are neither frequent nor primary.
        */}
        {!hasRemote && (
          <PublishDialog
            workspaceId={repository.home.workspaceId}
            repositoryId={repository.home.repositoryId}
            design={toDesignName(repository.home.designPath)}
          />
        )}

        {/*
          The bundle is exactly what a menu is for: an escape hatch somebody
          reaches for rarely, which was a full-width button with a paragraph
          under it. `docs/MILESTONE-38.5.md`
        */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="icon-sm" variant="ghost" aria-label="More repository actions">
                <MoreHorizontal aria-hidden />
              </Button>
            }
          />
          <DropdownMenuContent align="start" className="min-w-44">
            <DropdownMenuItem onClick={onDownloadBundle}>Download bundle</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {changes.length > 0 && branches.length > 1 && (
          <p className="text-xs leading-snug text-muted-foreground">
            Commit first to switch branches — moving rewrites these files, the way{" "}
            <span className="font-mono">git checkout</span> does.
          </p>
        )}
      </div>

      {/* What the provider actually said, where somebody can read it. A failure
          that only says "cannot reach the repository" sends people to the server
          log; "Resource not accessible by integration" sends them to the App's
          permissions, which is where the answer is.

          Red for `unreachable` alone, rather than for anything with a reason
          attached. A branch that moved and a copy with nowhere to push both
          arrive here with a sentence to read and a commit that LANDED — calling
          either one a failed commit says the wrong thing twice. */}
      {failure &&
        (state === "unreachable" ? (
          <p className="max-w-prose text-sm leading-snug text-destructive">
            The last commit failed: {failure}
          </p>
        ) : (
          <p className="max-w-prose text-sm leading-snug text-muted-foreground">{failure}</p>
        ))}

      {/*
        What is about to be committed, named rather than counted.

        "3 changes" is a number somebody has to trust; a list of paths is one
        they can check. It is also the only place the working tree is visible at
        all — everywhere else in this app a design is a picture.
      */}
      {changes.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Nothing uncommitted. The working tree matches the last commit on{" "}
          <span className="font-mono">{branch}</span>.
        </p>
      ) : (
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

      {/*
        Two fields, not one.

        A commit message is a subject and a body, and git joins them with a
        blank line — a convention that belongs in `commitMessage` rather than in
        a box somebody types into. The first build put the joined string in one
        control, where the blank line was invisible and one keystroke from gone:
        the draft rendered as "2 changes- moved node- scaled to 2".
      */}
      <div className="flex max-w-xl flex-col gap-2">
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

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={onCommit}
            disabled={changes.length === 0}
            isPending={isCommitting}
            pendingLabel="Committing…"
          >
            Commit
          </Button>

          {/*
            Offered only when there is something committed that has not
            travelled, and gated on there being anywhere to push.

            It is not a second way to do what Commit already does — `Commit`
            commits AND pushes, deliberately, because a local commit nobody
            pushed is work that lives in one browser. This is the other half of
            that: work that is already committed and did not get there.

            A repository with no remote counts its commits as unpushed — they
            are here and nowhere else, which is exactly true — and offering to
            send them would be a control that does nothing. Publishing is what
            gives them somewhere to go.
          */}
          {hasRemote && unpushed > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={onPush}
              isPending={isPushing}
              pendingLabel="Pushing…"
            >
              Push {unpushed === 1 ? "1 commit" : `${unpushed.toString()} commits`}
            </Button>
          )}
        </div>

        <p className="text-xs leading-snug text-muted-foreground">
          {hasRemote
            ? `Commits everything above and pushes it to ${branch}.`
            : `Commits everything above on ${branch} — this repository has no remote, so it stays here.`}
        </p>
      </div>
    </div>
  );
}
