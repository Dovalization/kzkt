"use client";

import { useState } from "react";

import { GitCommitVertical } from "lucide-react";

import { CHANGE_MARK, CHANGE_TONE } from "@/components/canvas/change-marks";
import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Noted } from "@/components/ui/noted";
import { Textarea } from "@/components/ui/textarea";
import { showFailure } from "@/components/workspace/show-failure";
import { buildCommitMessage } from "@/git-provider/commit-message";

import { useBottomPanel } from "./bottom-panel";
import { readRepositoryError } from "./repository-origin";

import type { BoundRepository } from "./design-provider";
import type { DraftCommitMessage } from "@/git-provider/commit-message";

interface AbsentBranchProps {
  branch: string;
  onOpenHistory: (() => void) | undefined;
}

interface CommitFormProps {
  repository: BoundRepository;
  /**
   * The commit landed. `reached` says whether it also got to the remote —
   * committing here pushes, so the two are one action with two outcomes.
   */
  onCommitted?: (reached: boolean) => void;
  /** The user left for History, so a surface over the board closes. */
  onOpenHistory?: () => void;
}

/**
 * What is about to be committed, and what to call it.
 *
 * The paths are NAMED rather than counted — "3 changes" is a number somebody
 * has to trust; a list is one they can check. It is also the only place the
 * working tree is visible at all, since everywhere else in this app a design is
 * a picture.
 */
export function CommitForm({ repository, onCommitted, onOpenHistory }: CommitFormProps) {
  /*
   * The draft as its two parts, which is how it is edited and how it is
   * displayed. `buildCommitMessage` is the only thing that knows git joins them with
   * a blank line, and it is called once, at the moment a commit needs one
   * string. Nobody typing into a box has to know that convention exists.
   */
  const [draft, setDraft] = useState<DraftCommitMessage | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);

  const { state, changes, branch, hasRemote } = repository.snapshot;
  const message = draft ?? repository.draftMessage();

  const onCommit = () => {
    setIsCommitting(true);
    void repository
      .commit(buildCommitMessage(message))
      .then((reached) => {
        setDraft(null);
        onCommitted?.(reached);
      })
      .catch((error: unknown) => {
        showFailure({ title: "Could not commit", ...readRepositoryError(error, repository) });
      })
      .finally(() => {
        setIsCommitting(false);
      });
  };

  if (state === "absent") return <AbsentBranch onOpenHistory={onOpenHistory} branch={branch} />;

  // Nothing to say when there is nothing to commit: an absent list is the answer. A line saying
  // so was the prose this panel exists to have removed.
  if (changes.length === 0) return null;

  const commitNote = hasRemote
    ? `Commits on ${branch} and pushes it.`
    : `Commits on ${branch} — this repository has no remote, so it stays here.`;

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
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
        blank line — a convention that belongs in `buildCommitMessage` rather than in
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
        className="text-sm"
      />

      <Noted
        note={commitNote}
        render={
          <Button
            size="sm"
            className="self-end"
            onClick={onCommit}
            isPending={isCommitting}
            pendingLabel="Committing…"
          />
        }
      >
        <GitCommitVertical aria-hidden data-icon="inline-start" />
        Commit on {branch}
      </Noted>
    </div>
  );
}

/**
 * A branch without this design has nothing to commit. Its own component, so that only it asks for
 * the bottom panel, which History is in.
 */
function AbsentBranch({ branch, onOpenHistory }: AbsentBranchProps) {
  const { select } = useBottomPanel();
  const openHistory = (): void => {
    select("history");
    onOpenHistory?.();
  };

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      <p className="text-sm leading-snug text-muted-foreground">
        <BranchName>{branch}</BranchName> does not hold this design. History lists the branches that
        do.
      </p>
      <Button variant="outline" size="sm" className="self-end" onClick={openHistory}>
        Open History
      </Button>
    </div>
  );
}
