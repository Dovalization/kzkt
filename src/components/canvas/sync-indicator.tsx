"use client";

import { useState } from "react";

import { GitCommitVertical } from "lucide-react";

import { useRepositorySync } from "@/components/canvas/design-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { commitMessage } from "@/git-provider/commit-message";
import { needsAttention } from "@/git-provider/sync-state";
import { TEXT_TONE } from "@/shared/lib/colours";

import type { DraftMessage } from "@/git-provider/commit-message";
import type { SyncState } from "@/git-provider/sync-state";
import type { Tone } from "@/shared/lib/colours";

/**
 * Where this design stands with its repository, and the button that settles it.
 *
 * **This is what pays for a thirty-second commit window.** At half a second
 * nobody needed telling; at thirty, a person who cannot see the difference
 * between "committed" and "not yet" reloads the page to check, and a tool
 * people reload to check on is a tool they do not trust.
 *
 * Absent entirely for a design that lives in Postgres — `useRepositorySync`
 * answers `null` there, which is invariant 12's interim clause showing up as a
 * component that does not render rather than as a rule somebody remembers.
 */

const LABEL: Record<SyncState, string> = {
  clean: "Committed",
  dirty: "Uncommitted",
  committing: "Committing…",
  behind: "Branch moved",
  conflicted: "Edits not reapplied",
  unreachable: "Cannot reach the repository",
};

/**
 * The ramp, borrowed rather than invented: the same tokens a node's status
 * wears, because "this needs attention" is one idea and the app should say it
 * one way.
 *
 * `undefined` for the two ordinary states, which inherit the button's own
 * colour. Painting `dirty` would put a coloured mark on screen for most of
 * every editing session, and an indicator that is always lit is one nobody
 * reads when it finally means something.
 */
const TONE: Record<SyncState, Tone | undefined> = {
  clean: "status-idle",
  dirty: undefined,
  committing: undefined,
  behind: "status-queueing",
  conflicted: "status-saturated",
  unreachable: "status-saturated",
};

const toneClass = (state: SyncState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

export function SyncIndicator() {
  const sync = useRepositorySync();
  /*
   * The draft as its two parts, which is how it is edited and how it is
   * displayed. `commitMessage` is the only thing that knows git joins them with
   * a blank line, and it is called once, at the moment a commit needs one
   * string. Nobody typing into a box has to know that convention exists.
   */
  const [draft, setDraft] = useState<DraftMessage | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);

  if (!sync) return null;

  const { state, lastResult } = sync.snapshot;

  const failure =
    lastResult?.outcome === "failed"
      ? lastResult.reason
      : lastResult?.outcome === "rate-limited"
        ? `rate limited — try again in ${Math.ceil(lastResult.retryAfterMs / 1000)}s`
        : undefined;

  /** Opening drafts the message; closing throws the draft away. */
  const toggle = (next: boolean) => {
    setDraft(next ? sync.draftMessage() : null);
  };

  const onCommit = () => {
    void commit().catch(() => {
      toast.add({ title: "That checkpoint could not be committed" });
    });
  };

  const commit = async () => {
    if (draft === null) return;
    setIsCommitting(true);
    try {
      await sync.checkpoint(commitMessage(draft));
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
            aria-label={`${LABEL[state]} — ${sync.branch}`}
          />
        }
      >
        {state === "committing" ? (
          <Spinner aria-hidden data-icon="inline-start" />
        ) : (
          <GitCommitVertical aria-hidden data-icon="inline-start" className={toneClass(state)} />
        )}
        <span className={needsAttention(state) ? toneClass(state) : undefined}>{LABEL[state]}</span>
      </PopoverTrigger>

      {/* Named for the same reason `legend-popover` is: Base UI renders a
          `role="dialog"`, and axe fails one with no accessible name. Caught
          by the story suite rather than by review. */}
      <PopoverContent aria-label="Checkpoint" align="end" className="flex w-80 flex-col gap-2 p-3">
        <p className="text-sm font-medium">Checkpoint</p>
        <p className="text-sm leading-snug text-muted-foreground">
          Commits everything now, under a message you write, on{" "}
          <span className="font-mono">{sync.branch}</span>.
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

        <Button size="sm" onClick={onCommit} isPending={isCommitting} pendingLabel="Committing…">
          Commit
        </Button>
      </PopoverContent>
    </Popover>
  );
}
