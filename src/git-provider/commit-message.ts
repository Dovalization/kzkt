import { MAX_SLUG_LENGTH } from "@/git-provider/design-path";

/**
 * A commit message as its two parts, never as one string with a convention in
 * it.
 *
 * Git joins a subject and a body with a blank line, and **that convention is
 * git's, not a thing a person editing a message should have to know.** The
 * first build returned the joined string and put it in one control, where the
 * blank line was invisible and easy to destroy. Two fields say what the two
 * parts are; `buildCommitMessage` puts them back together at the one point that
 * needs a single string.
 */
export interface DraftCommitMessage {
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
export const buildDraftCommitMessage = (lines: readonly string[]): DraftCommitMessage => {
  const first = lines[0];

  if (first === undefined) return { subject: "Update design", body: "" };
  if (lines.length === 1) return { subject: capitalise(first), body: "" };

  return {
    subject: capitalise(`${lines.length} changes`),
    body: lines.map((line) => `- ${line}`).join("\n"),
  };
};

/**
 * The two parts as the one string a commit takes.
 *
 * The blank line lives here and only here, which is the point of the split: one
 * place knows git's convention, and it is not a person typing into a box.
 */
export const buildCommitMessage = (draft: DraftCommitMessage): string => {
  const subject = draft.subject.trim() || "Update design";
  const body = draft.body.trim();

  return body === "" ? subject : `${subject}\n\n${body}`;
};

/**
 * Labels are written lower-case for the timeline, where they follow a name.
 * A commit subject starts a sentence.
 */
const capitalise = (line: string): string => line.charAt(0).toUpperCase() + line.slice(1);

/**
 * A branch name git will take, from whatever somebody typed.
 *
 * git refuses spaces, `..`, `~`, `^`, `:` and a trailing `.lock`, and refusing
 * on its behalf with an error message teaches nobody anything — so the subject
 * becomes a name the same way a design title becomes a file name
 * (`git-provider/design-path.ts`), and for the same reason.
 */
export const toBranchName = (subject: string): string => {
  const slug = subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");

  return slug === "" ? "work" : slug;
};
