import type { HistoryEntry } from "kzkt/design/history";

/**
 * A commit message, drafted from what was actually done.
 *
 * **Possible only because commands are semantic.** Phase 15 made every mutation
 * a serialisable `Command` with a human label — "added cache", "scaled DB to
 * 9" — and Phase 16 persisted them. A tool whose undo stack was a set of
 * before-and-after snapshots would have nothing to write here but a timestamp.
 *
 * Two kinds, because they are read by different people at different times. A
 * WIP message is read by nobody and exists so the log is not blank; a
 * checkpoint message is a git commit somebody will meet in a `git log`, in a
 * blame, in a pull request — so it is a DRAFT rather than a message, and the
 * person editing gets the last word.
 */

/** git's own convention, and what every viewer truncates at. */
const SUBJECT_LIMIT = 72;

/** Labels, in order, with runs of the same label collapsed to a count. */
const summarise = (entries: readonly HistoryEntry[]): string[] =>
  entries.reduce<string[]>((lines, entry) => {
    const previous = lines.at(-1);
    // A drag is a command per frame and every one of them carries the same
    // label. Listing "moved node" forty times is a message nobody reads past.
    if (previous?.startsWith(entry.label)) {
      const already = previous.match(/ \((\d+)\)$/)?.[1];
      lines[lines.length - 1] =
        `${entry.label} (${already === undefined ? 2 : Number(already) + 1})`;
      return lines;
    }
    return [...lines, entry.label];
  }, []);

/**
 * The message an automatic commit carries.
 *
 * Prefixed `wip:` on purpose and not configurably: these are squashed beneath a
 * checkpoint, so the prefix is what makes an un-squashed run obvious in a log —
 * somebody looking at a branch of thirty `wip:` commits can see at a glance
 * that no checkpoint was ever made.
 */
export const wipMessage = (entries: readonly HistoryEntry[]): string => {
  const lines = summarise(entries);
  const first = lines[0];

  if (first === undefined) return "wip: update design";
  if (lines.length === 1) return truncated(`wip: ${first}`);

  return truncated(`wip: ${lines.length} changes`);
};

/**
 * A commit message as its two parts, never as one string with a convention in
 * it.
 *
 * Git joins a subject and a body with a blank line, and **that convention is
 * git's, not a thing a person editing a message should have to know.** The
 * first build returned the joined string and put it in one control, where the
 * blank line was invisible and easy to destroy. Two fields say what the two
 * parts are; `commitMessage` puts them back together at the one point that
 * needs a single string.
 */
export interface DraftMessage {
  subject: string;
  /** Empty when there is nothing a subject cannot say. */
  body: string;
}

/**
 * What a checkpoint OPENS WITH, before somebody edits it.
 *
 * A subject that says what happened and a body that lists it. The body is where
 * a long run of edits goes, because a subject line that has to be truncated has
 * lost the information it was truncated for.
 */
export const draftCheckpointMessage = (entries: readonly HistoryEntry[]): DraftMessage => {
  const lines = summarise(entries);
  const first = lines[0];

  if (first === undefined) return { subject: "Update design", body: "" };
  if (lines.length === 1) return { subject: capitalised(first), body: "" };

  return {
    subject: capitalised(`${lines.length} changes`),
    body: lines.map((line) => `- ${line}`).join("\n"),
  };
};

/**
 * The two parts as the one string a commit takes.
 *
 * The blank line lives here and only here, which is the point of the split: one
 * place knows git's convention, and it is not a person typing into a box.
 */
export const commitMessage = (draft: DraftMessage): string => {
  const subject = draft.subject.trim() || "Update design";
  const body = draft.body.trim();

  return body === "" ? subject : `${subject}\n\n${body}`;
};

/**
 * An ellipsis rather than a hard cut, so a reader can see the line was cut
 * rather than wondering whether the label really ended there.
 */
const truncated = (subject: string): string =>
  subject.length <= SUBJECT_LIMIT ? subject : `${subject.slice(0, SUBJECT_LIMIT - 1)}…`;

/**
 * Labels are written lower-case for the timeline, where they follow a name.
 * A commit subject starts a sentence.
 */
const capitalised = (line: string): string => line.charAt(0).toUpperCase() + line.slice(1);
