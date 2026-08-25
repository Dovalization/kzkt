"use client";

import { useState } from "react";

import { GitCommitVertical } from "lucide-react";

import { useRepositoryBinding } from "@/components/canvas/design-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { commitMessage } from "@/git-provider/commit-message";
import { TEXT_TONE } from "@/shared/lib/colours";
import { needsAttention } from "@/workspace/local-repository-state";

import type { DraftMessage } from "@/git-provider/commit-message";
import type { Tone } from "@/shared/lib/colours";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";
import type { ChangeKind } from "@/workspace/status";

/**
 * Where this design stands with its repository, and the button that settles it.
 *
 * **This is what pays for a thirty-second commit window.** At half a second
 * nobody needed telling; at thirty, a person who cannot see the difference
 * between "committed" and "not yet" reloads the page to check, and a tool
 * people reload to check on is a tool they do not trust.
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

  if (!repository) return null;

  const { state, failure, changes } = repository.snapshot;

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
      link.download = `${repository.branch}.bundle`;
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

  return (
    <Popover open={draft !== null} onOpenChange={toggle}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            // The branch is on the control rather than beside it: it is the
            // answer to "committed WHERE", which is the question somebody has
            // the moment they notice this is not Postgres.
            aria-label={`${LABEL[state]} — ${repository.branch}`}
          />
        }
      >
        {state === "pushing" ? (
          <Spinner aria-hidden data-icon="inline-start" />
        ) : (
          <GitCommitVertical aria-hidden data-icon="inline-start" className={toneClass(state)} />
        )}
        <span className={needsAttention(state) ? toneClass(state) : undefined}>{LABEL[state]}</span>
      </PopoverTrigger>

      {/* Named for the same reason `legend-popover` is: Base UI renders a
          `role="dialog"`, and axe fails one with no accessible name. Caught
          by the story suite rather than by review. */}
      <PopoverContent aria-label="Commit" align="end" className="flex w-80 flex-col gap-2 p-3">
        <p className="text-sm font-medium">Commit</p>
        <p className="text-sm leading-snug text-muted-foreground">
          Commits everything now, under a message you write, on{" "}
          <span className="font-mono">{repository.branch}</span>.
        </p>

        {/* What the provider actually said, where somebody can read it. A
            failure that only says "cannot reach the repository" sends people to
            the server log; "Resource not accessible by integration" sends them
            to the App's permissions, which is where the answer is. */}
        {failure && (
          <p className="text-sm leading-snug text-destructive">The last commit failed: {failure}</p>
        )}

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
          onChange={(event) => setDraft({ subject: event.target.value, body: draft?.body ?? "" })}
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

        <Button size="sm" onClick={onCommit} isPending={isCommitting} pendingLabel="Committing…">
          Commit
        </Button>

        {/*
          The escape hatch, and it belongs beside the commit rather than in a
          settings page: this is the repository's popover, and "take my work
          somewhere else" is a thing about this repository.
        */}
        <div className="mt-1 flex flex-col gap-1 border-t border-border/60 pt-3">
          <Button size="sm" variant="outline" onClick={onDownloadBundle}>
            Download bundle
          </Button>
          <p className="text-xs leading-snug text-muted-foreground">
            Every branch and its history, in one file. `git clone` it anywhere — it needs no account
            and no network.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
