/**
 * Where a design's local repository stands: what is committed, and what has
 * travelled.
 *
 * **This was `SyncState` in `git-provider/` until 2026-08-25, and "sync" is the
 * word this architecture is defined against.** `docs/GIT-NATIVE.md` rejects the
 * mirroring design as "the sync-bug factory the substrate avoids", and invariant
 * 12's amendment says it outright: reconciling a working copy with its remote
 * "is not a sync process somebody has to write, it is what git is". A type named
 * for two stores being reconciled describes the thing that was NOT built.
 *
 * **`Local` is here and deliberately absent from `Repository` itself.** Inside
 * this context a repository is local and the qualifier would be noise; this type
 * is read almost entirely in `components/`, which is the one place where a
 * `Repository` from Git provider — a remote address — is also in scope. The
 * qualifier earns its keep where the type travels rather than where it lives.
 *
 * **One state changed meaning rather than the list merely growing.** Phase 31
 * had no disk: the only way to make work durable was to commit it, so `dirty`
 * meant "this exists in one tab and nowhere else" — a warning, on a
 * thirty-second timer. With a working tree the same situation is work written to
 * a real repository on a real filesystem, which is safe, ordinary, and what
 * every editor calls unsaved-but-written. Keeping the word would have meant one
 * label covering both a hazard and a normal condition, so the axis split in two:
 * whether the working tree matches the last commit, and whether that commit has
 * reached the remote, are separate questions with separate remedies.
 * `docs/MILESTONE-32.md`
 */

/**
 * What a push answered, in this context's own words.
 *
 * **Three values where the remote reports many, and the collapsing is the
 * point.** An error, a quota and a dropped connection are different facts about
 * a REMOTE and identical facts about a working copy: the work is here and did
 * not get there. `unreachable` is all of them, because there is one remedy.
 * The port carried a four-value `CommitResult` when a push was a REST write, and
 * mirroring it here would have been duplication with a rename — `pushBranch`
 * throws now, and this is where a thrown thing becomes something to render.
 *
 * `rejected` rather than `stale` for the same reason: `stale` describes the
 * parent sha the remote refused, which is the remote's account of it. Git's own
 * word for this from the pushing side is rejected — "updates were rejected
 * because the remote contains work that you do not have locally" — and being
 * behind is exactly what that means here.
 *
 * The payloads are not lost, only sent where they are read: the sha becomes
 * `basedOn` and the reason becomes `failure`, both in `repository-binding.ts`,
 * one line from this translation.
 */
export type PushStatus =
  /** The remote has this work. */
  | "pushed"
  /** The remote refused it: it holds work this copy does not. */
  | "rejected"
  /** It could not be delivered — an error, a quota, a network. */
  | "unreachable";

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
  | "unpushed"
  /** A push is in flight right now. */
  | "pushing"
  /** The branch moved somewhere else. Transient; a refresh and rebase follow. */
  | "behind"
  /** A rebase could not replay work onto the newer document. */
  | "conflicted"
  /** The last push could not be made. */
  | "unreachable"
  /**
   * This design is not on the branch HEAD is on.
   *
   * **Not a failure, and that is why it needed a state of its own.** A
   * repository holds many designs and a branch is a different set of them, so
   * a design added on `main` is simply not on a branch cut before it. It used
   * to arrive as an exception out of `readFile` and land in the catch that
   * calls every throw a storage failure, so the bar said "cannot reach the
   * repository" about a repository it had just read. `docs/MILESTONE-37.md`
   */
  | "absent";

export interface LocalRepositoryInputs {
  /** The working tree differs from the last commit. */
  hasUncommittedChanges: boolean;
  /** There is a local commit the remote does not have. */
  hasUnpushedCommits: boolean;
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
 * One state, by precedence, and the order is the whole design.
 *
 * Read top to bottom as "what does this person most need to know":
 *
 * 0. **`absent`** — the design is not on this branch, which beats everything
 *    including lost work: every other state is a claim about a document that is
 *    not there, and reading "uncommitted" while the file is missing sends
 *    somebody to commit something that does not exist.
 * 2. **`unreachable`** — the last push could not be made. It beats the two
 *    ordinary states because the reason the work has not travelled is the
 *    failure, and showing "uncommitted" would suggest committing is enough.
 * 3. **`pushing`** — in flight. Beats the rest for the ordinary reason a
 *    spinner beats a warning: something is being done about it.
 * 4. **`behind`** — the branch moved. Worth naming because it is the moment
 *    somebody else's commit arrives.
 * 5. **`uncommitted`** — before `unpushed`, because it is the NEARER action. If
 *    both are true, committing is the next thing to do and pushing follows it.
 * 6. **`unpushed`** — committed here and nowhere else.
 * 7. **`saved`** — everything is everywhere.
 */
export const toLocalRepositoryState = (inputs: LocalRepositoryInputs): LocalRepositoryState => {
  if (inputs.isDesignAbsent) return "absent";
  if (inputs.droppedOnRebase > 0) return "conflicted";
  if (inputs.lastPush === "unreachable") return "unreachable";

  if (inputs.isPushing) return "pushing";
  if (inputs.lastPush === "rejected") return "behind";

  if (inputs.hasUncommittedChanges) return "uncommitted";
  return inputs.hasUnpushedCommits ? "unpushed" : "saved";
};

/**
 * Whether a state is one somebody has to do something about.
 *
 * **`uncommitted` is not, and neither is `unpushed`.** The first is the ordinary
 * condition of editing and the work is on a disk; the second is a normal step
 * between committing and pushing. Painting either as a problem would train
 * people to ignore the indicator that has to work when it matters — which is
 * the argument that kept `dirty` off this list, applied to the two states that
 * replaced it.
 */
export const needsAttention = (state: LocalRepositoryState): boolean =>
  state === "conflicted" || state === "unreachable" || state === "absent";
