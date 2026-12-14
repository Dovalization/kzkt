/**
 * Where a design's local repository stands: what is committed, and what has
 * travelled.
 */

/**
 * What a push answered, in this context's own words.
 *
 * An error, a quota and a dropped connection are different facts about a REMOTE and identical facts
 * about a working copy: the work is here and did not get there. `unreachable` is all of them, because
 * there is one remedy. `rejected` and not `stale`: `stale` is the remote's account of the parent sha
 * it refused, and git's own word from the pushing side is rejected.
 */
export type PushStatus =
  /** The remote has this work. */
  | "pushed"
  /** The remote refused it: it holds work this copy does not. */
  | "rejected"
  /** It could not be delivered — an error, a quota, a network. */
  | "unreachable"
  /** The git proxy holds no live connection to the repository's host. */
  | "not-connected";

export type LocalRepositoryState =
  /** The working tree is the last commit, and the remote has it. Nothing to do. */
  | "saved"
  /**
   * Edits written to the working tree that no commit contains.
   *
   * The ordinary state of editing, and NOT a warning — the work is on a disk.
   * What it is missing is a message and a place in the history.
   */
  | "uncommitted"
  /**
   * Committed here, and nowhere else.
   *
   * Worth saying plainly, because this is the state the milestone's own risk
   * section is about: a browser can evict storage, and the account does not
   * carry the work. Not `needsAttention` — it is a normal step on the way — but
   * never silent either.
   */
  | "ahead"
  /** A push is in flight right now. */
  | "pushing"
  /** The branch moved somewhere else. Transient; a refresh and rebase follow. */
  | "behind"
  /** A rebase could not replay work onto the newer document. */
  | "conflicted"
  /** The last push could not be made. */
  | "unreachable"
  /** The last push found no live connection to the repository's Git provider. Reconnecting fixes it. */
  | "not-connected"
  /**
   * This design is not on the branch HEAD is on.
   *
   * **Not a failure, and that is why it needed a state of its own.** A
   * repository holds many designs and a branch is a different set of them, so
   * a design added on `main` is simply not on a branch cut before it. It used
   * to arrive as an exception out of `readFile` and land in the catch that
   * calls every throw a storage failure, so the bar said "cannot reach the
   * repository" about a repository it had just read. Phase 37
   */
  | "absent";

export interface LocalRepositoryInputs {
  /** The working tree differs from the last commit. */
  hasUncommittedChanges: boolean;
  /** There is a local commit the remote does not have. */
  hasCommitsAhead: boolean;
  /** A push is in flight right now. */
  isPushing: boolean;
  /** What the last push answered, or nothing before the first one. */
  lastPush: PushStatus | undefined;
  /**
   * Commands a rebase could not replay onto the newer document.
   *
   * Separate from `lastPush` because it is the OUTCOME of recovering from a
   * stale write rather than the write itself — by the time this is non-zero,
   * the push that was refused is old news and what matters is the work that did
   * not survive.
   */
  droppedOnRebase: number;
  /** The design this canvas is about is not on the branch HEAD is on. */
  isDesignAbsent: boolean;
}

/**
 * One state, by precedence: what does this person most need to know. `absent` beats everything,
 * including lost work, because every other state is a claim about a document that is not there.
 * `unreachable` beats the ordinary states, because the failure is the reason the work has not
 * travelled. `pushing` beats the rest, because something is being done about it. `uncommitted` comes
 * before `ahead`, because committing is the nearer action.
 */
export const toLocalRepositoryState = (inputs: LocalRepositoryInputs): LocalRepositoryState => {
  if (inputs.isDesignAbsent) return "absent";
  if (inputs.droppedOnRebase > 0) return "conflicted";
  if (inputs.lastPush === "unreachable") return "unreachable";
  if (inputs.lastPush === "not-connected") return "not-connected";

  if (inputs.isPushing) return "pushing";
  if (inputs.lastPush === "rejected") return "behind";

  if (inputs.hasUncommittedChanges) return "uncommitted";
  return inputs.hasCommitsAhead ? "ahead" : "saved";
};

/**
 * Whether a state is one somebody has to do something about.
 *
 * **`uncommitted` is not, and neither is `ahead`.** The first is the ordinary
 * condition of editing and the work is on a disk; the second is a normal step
 * between committing and pushing. Painting either as a problem would train
 * people to ignore the indicator that has to work when it matters — which is
 * the argument that kept `dirty` off this list, applied to the two states that
 * replaced it.
 */
export const needsAttention = (state: LocalRepositoryState): boolean =>
  state === "conflicted" ||
  state === "unreachable" ||
  state === "not-connected" ||
  state === "absent";
