import { toLocalRepositoryState } from "@/workspace/local-repository-state";

import type { AppError } from "@/shared/errors/app-error";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";
import type { FileChange } from "@/workspace/status";

/**
 * What a repository-backed design looks like from outside the binding.
 *
 * Lifted out of `repository-binding.ts` when that file hit its line budget, and
 * it is the right seam rather than the convenient one: this is the CONTRACT —
 * the value every consumer draws from — and the binding is the machinery that
 * maintains it. `design-provider.tsx` and the tests both wanted the type
 * without wanting the machinery.
 */
/** Everything a caller draws, in one value. */
export interface LocalRepositorySnapshot {
  state: LocalRepositoryState;
  /** What the next commit takes: this design, where it has changes. */
  changes: FileChange[];
  /** The other files of this copy with changes. They stay as they are, and a switch of branch waits for them. */
  otherChanges: FileChange[];
  /** The file of this design, where it has changes that are not committed. */
  uncommittedText: string | undefined;
  /** The text of `kzkt.config.yaml` at the root of the working copy, where there is one. */
  configText: string | undefined;
  /** Every branch this repository has. */
  branches: string[];
  /**
   * The names the REMOTE has, so the panel can say which branches are
   * local-only. Empty for a repository with no remote — nothing is out there,
   * which is the honest answer rather than a missing one.
   *
   * It cannot be derived here: a working copy's list is its own refs, and the
   * tracking ref a new branch inherits from its parent records "based on a
   * commit the remote has", not "the remote has this branch".
   */
  remoteBranches: string[];
  /**
   * A branch the address named that NOTHING has — not the remote, not this
   * working copy. The canvas is on the branch it seeded from instead, and the
   * URL has to be corrected to say so.
   *
   * **Only the client can decide this.** A branch made here and never pushed is
   * invisible to the provider, so the page reports what it could not read and
   * this is where that report becomes a verdict.
   */
  unknownBranch: string | undefined;
  /**
   * The branch moved under work that is still here, and what it moved to.
   *
   * `base` is the commit both lines came from, absent when there is not exactly one: none means unrelated
   * histories, which is the migration case, and several means a criss-cross.
   *
   * `reason` is passed rather than inferred. "The branch moved under your work" is a false sentence for a
   * migration, where the substrate moved, and inferring it would make one state mean two things.
   */
  diverged:
    | { sha: string; text: string; base?: { sha: string; text: string }; reason?: "migrated" }
    | undefined;
  /** The one HEAD is on, which is where a commit lands. */
  branch: string;
  /**
   * The commit HEAD points at, or `undefined` before the first one.
   *
   * **Published so a reader can tell when the log moved.** `refresh` already
   * resolves it to decide whether anything is unpushed; nothing else on this
   * snapshot changes reliably when a commit lands, which the Commits tab found
   * the hard way — a repository opens `saved` and stays `saved`, so a panel
   * keyed on `state` read an empty log once and never looked again.
   */
  head: string | undefined;
  droppedOnRebase: number;
  /**
   * The remote commit the branch HEAD is on was last seen at.
   *
   * **The branch HEAD is on, not the one the page was rendered for.** The
   * status bar names both side by side, so a sha about the default branch
   * sitting beside `sale-prep-2026` is a contradiction a user can see. The
   * `openedAt`-scoped value survives as `basedOn()`, which is a different
   * question — whether a refresh brought a head this client has not built on.
   */
  remoteSha: string;
  /**
   * Whether this repository has anywhere to push at all.
   *
   * **A repository with no remote is not a broken one**, and the difference
   * matters on screen: `ahead` reads "committed here, and nowhere else",
   * which is a step on the way somewhere. With no remote there is no
   * somewhere, and clearing this browser's storage takes the work with it. The
   * workspace surface says it loudly for the same reason.
   */
  hasRemote: boolean;
  /**
   * Branches whose tree holds this design, for a copy sitting on one that does
   * not.
   *
   * Empty in the ordinary case, and only computed when the design IS absent —
   * `refresh` runs on every edit and asking this costs a tree walk per branch.
   */
  designOn: string[];
  /** How many commits are here and nowhere else. */
  commitsAhead: number;
  /**
   * Commits the remote has on this branch that are not here, as fresh as the last fetch. A number that
   * silently re-fetched to stay current would spend a request on every edit.
   */
  incoming: number;
  /** Why the design or its commits are not where they should be. */
  failure: RepositoryProblem | undefined;
}

/**
 * A repository with a remote can hold designs of other people and of other tabs, and a commit takes the
 * one on the board. One with no remote holds one design, whose rename is two files in one commit.
 */
export const splitChanges = (
  pending: FileChange[],
  ownPath: string | undefined,
): Pick<LocalRepositorySnapshot, "changes" | "otherChanges"> => {
  const isOwn = ({ path }: FileChange) => ownPath === undefined || path === ownPath;
  return {
    changes: pending.filter(isOwn),
    otherChanges: pending.filter((change) => !isOwn(change)),
  };
};

/** Whether a switch of branch would write over something: it puts every file of the copy anew. */
export const hasWorkUnderSwitch = ({ changes, otherChanges }: LocalRepositorySnapshot): boolean =>
  changes.length + otherChanges.length > 0;

/**
 * Whether their version would write over work that is in no commit. Another design has a file of its
 * own. Their own text is no work: an answer that the disk refused halfway leaves it here.
 */
export const hasWorkUnderTheirs = ({ uncommittedText, diverged }: LocalRepositorySnapshot) =>
  uncommittedText !== undefined && uncommittedText !== diverged?.text;

export interface RepositoryProblem {
  /**
   * What was being done. A backup answers a `save` that failed, because the design is on the board
   * and nowhere else. A second try answers the other two.
   */
  step: "save" | "push" | "sync";
  error: AppError;
}

export const initialSnapshot = (
  headSha: string,
  branch: string,
  hasRemote = true,
): LocalRepositorySnapshot => ({
  state: "saved",
  branches: [branch],
  remoteBranches: [],
  unknownBranch: undefined,
  diverged: undefined,
  branch,
  // The working copy has not been opened yet, so there is no local commit to
  // name. `headSha` beside it is the REMOTE's, which is a different fact.
  head: undefined,
  changes: [],
  otherChanges: [],
  uncommittedText: undefined,
  configText: undefined,
  designOn: [],
  droppedOnRebase: 0,
  commitsAhead: 0,
  incoming: 0,
  hasRemote,
  remoteSha: headSha,
  failure: undefined,
});

export { toLocalRepositoryState };
