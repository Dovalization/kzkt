import { toLocalRepositoryState } from "@/workspace/local-repository-state";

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
  /** What the working tree has that the last commit does not. */
  changes: FileChange[];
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
   * **A state rather than the sentence it used to be.** `reconcile` refused
   * with a `failure` string, which a panel can print and nothing can act on —
   * it did not say what differs, whether the difference matters, or offer
   * anything but giving up. Carrying the remote's sha AND its bytes is what
   * lets a comparison exist at all: two complete designs, which was the only
   * shape available when this was written because there was no merge base and
   * could not be. Phase 39.5 made one exist — the working copy is a clone — and
   * the comparison stayed, because two whole designs is still a better answer
   * than conflict markers in a file nobody edits by hand.
   * `docs/MILESTONE-39.md`, `docs/MILESTONE-39.5.md`
   *
   * **`base` is the commit both lines came from**, absent when there is not
   * exactly one — no base means unrelated histories, which is the migration
   * case, and several means a criss-cross. It carries bytes for the same reason
   * `sha` does: what the base SAID is what turns "these two documents differ"
   * into "you changed this and they changed that", and a changeset derived from
   * it replays without needing a session's command log to still be in memory.
   *
   * **`reason` is passed rather than inferred**, and that was an open question
   * at Phase 39.5's gate. The state is the same either way — two designs, no
   * shared commit — but "the branch moved under your work" is a false sentence
   * for a migration, where the branch did not move and the substrate did.
   * Inferring it would mean one state meaning two things, which is how the
   * branch address went wrong once already. `docs/MILESTONE-38.md`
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
   * sitting beside `sale-prep-2026` is a contradiction a reader can see. The
   * `openedAt`-scoped value survives as `basedOn()`, which is a different
   * question — whether a refresh brought a head this client has not built on.
   */
  remoteSha: string;
  /**
   * Whether this repository has anywhere to push at all.
   *
   * **A repository with no remote is not a broken one**, and the difference
   * matters on screen: `unpushed` reads "committed here, and nowhere else",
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
  /**
   * How many commits are here and nowhere else.
   *
   * A number rather than the boolean `unpushed` already implies, because a
   * partial push is a real state: replay stops at the first refusal and the
   * remote keeps the prefix, so "three of five are still here" is a different
   * thing to know from "some of it is". `docs/MILESTONE-33.md`
   */
  unpushed: number;
  /**
   * Commits the remote has on this branch that are not here.
   *
   * **The `↓N` Phase 38.5 deferred**, and it was deferred for a reason that no
   * longer exists: counting them needed a provider comparison and a cadence to
   * refresh it. It is `git.log` between two refs this repository already holds.
   *
   * As fresh as the last fetch, which is what every git client shows and is
   * the honest reading — a number that silently re-fetched to stay current
   * would spend a request on every edit.
   */
  incoming: number;
  /**
   * Why the last push could not be made, in words somebody can read.
   *
   * Translated here rather than carried as a `CommitResult`, for the same
   * reason `PushStatus` exists: a retry delay in milliseconds and a provider's
   * reason string are the remote context's shape, and a component drawing a
   * sentence should not be the thing that knows how to phrase either.
   */
  failure: string | undefined;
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
  designOn: [],
  droppedOnRebase: 0,
  unpushed: 0,
  incoming: 0,
  hasRemote,
  remoteSha: headSha,
  failure: undefined,
});

export { toLocalRepositoryState };
