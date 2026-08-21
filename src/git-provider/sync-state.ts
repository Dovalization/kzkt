import type { CommitResult } from "@/git-provider/port";

/**
 * Where a repository-backed design stands with its repository.
 *
 * **Six states where the app had two**, and that is not polish — it is what
 * pays for the cadence. `docs/MILESTONE-31.md` sets the commit debounce at
 * thirty seconds, so at any moment there may be half a minute of work that
 * exists only in this tab. At half a second nobody needed to be told; at thirty
 * seconds, a person who cannot see the difference between "saved" and "not yet"
 * is a person who reloads the page to check.
 *
 * `ahead` — local commits not in the target repository — is deliberately absent.
 * It only becomes reachable when retarget exists (Phase 34), and a state
 * nothing can enter is a state that misleads whoever reads the list.
 */
export type SyncState = "clean" | "dirty" | "committing" | "behind" | "conflicted" | "unreachable";

export interface SyncInputs {
  /** Edits in this tab that no commit contains yet. */
  hasUnsavedWork: boolean;
  /** A write is in flight right now. */
  isCommitting: boolean;
  /** What the last write answered, or nothing before the first one. */
  lastResult: CommitResult | undefined;
  /**
   * Commands a rebase could not replay onto the newer document.
   *
   * Separate from `lastResult` because it is the OUTCOME of recovering from a
   * stale write rather than the write itself — by the time this is non-zero,
   * the commit that was refused is old news and what matters is the work that
   * did not survive.
   */
  droppedOnRebase: number;
}

/**
 * One state, by precedence, and the order is the whole design.
 *
 * Read top to bottom as "what does this person most need to know":
 *
 * 1. **`conflicted`** — work was lost in a rebase. Nothing else competes with
 *    that, including a write currently succeeding.
 * 2. **`unreachable`** — the last write could not be made. It beats `dirty`
 *    because the reason the work is not durable is the failure, and showing
 *    "unsaved" would suggest waiting is enough.
 * 3. **`committing`** — in flight. Beats `dirty` for the ordinary reason a
 *    spinner beats a warning: something is being done about it.
 * 4. **`behind`** — the branch moved. Transient, since a refresh and rebase
 *    follow, and worth naming because it is the moment somebody else's commit
 *    arrives.
 * 5. **`dirty`** — edits not yet committed. The state that has never existed.
 * 6. **`clean`** — the working state is the last commit.
 */
export const syncStateFrom = (inputs: SyncInputs): SyncState => {
  if (inputs.droppedOnRebase > 0) return "conflicted";

  const last = inputs.lastResult;
  if (last?.outcome === "failed" || last?.outcome === "rate-limited") return "unreachable";

  if (inputs.isCommitting) return "committing";
  if (last?.outcome === "stale") return "behind";

  return inputs.hasUnsavedWork ? "dirty" : "clean";
};

/**
 * Whether a state is one somebody has to do something about.
 *
 * `dirty` is not: it is the ordinary condition of editing, and painting it as a
 * problem every thirty seconds would train people to ignore the indicator that
 * has to work when it matters.
 */
export const needsAttention = (state: SyncState): boolean =>
  state === "conflicted" || state === "unreachable";
