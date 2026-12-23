import { describe, expect, it } from "vitest";

import {
  type LocalRepositoryInputs,
  needsAttention,
  toLocalRepositoryState,
} from "@/workspace/local-repository-state";

/**
 * Where a design's local repository stands.
 *
 * Moved here from `tests/git-provider/git-provider-write.test.ts` with the type it covers:
 * this is a statement about a repository on the user's own disk, and the
 * context that reaches GitHub knows nothing about one.
 *
 * The cases changed with the model rather than being renamed. Phase 31's
 * `dirty` meant "in one tab and nowhere else" and was a warning; with a working
 * tree the same situation is written to a real repository, so it split into
 * `uncommitted` (on disk, not in a commit) and `unpushed` (in a commit, not on
 * the remote) — two facts with two remedies.
 */

const inputs = (over: Partial<LocalRepositoryInputs> = {}): LocalRepositoryInputs => ({
  hasUncommittedChanges: false,
  hasCommitsAhead: false,
  isPushing: false,
  lastPush: undefined,
  droppedOnRebase: 0,
  isDesignAbsent: false,
  ...over,
});

describe("a design that is not on the branch HEAD is on", () => {
  it("beats every other state, because they are all about a document that is not there", () => {
    // Every input that would otherwise win, set at once. `conflicted` is the
    // top of the ordinary precedence and lost work is the loudest thing this
    // model says — and it still loses to a file that is not there, because
    // "uncommitted" would send somebody to commit something that does not
    // exist.
    expect(
      toLocalRepositoryState(
        inputs({
          isDesignAbsent: true,
          droppedOnRebase: 3,
          lastPush: "unreachable",
          isPushing: true,
          hasUncommittedChanges: true,
          hasCommitsAhead: true,
        }),
      ),
    ).toBe("absent");
  });

  it("is something to do about, unlike the two ordinary states", () => {
    expect(needsAttention("absent")).toBe(true);
  });
});

describe("where a design's local repository stands", () => {
  it("is saved when the tree, the last commit and the remote all agree", () => {
    expect(toLocalRepositoryState(inputs())).toBe("saved");
  });

  it("is uncommitted when the working tree has edits no commit contains", () => {
    // Not a warning: this work is on a disk. What it lacks is a message and a
    // place in the history.
    expect(toLocalRepositoryState(inputs({ hasUncommittedChanges: true }))).toBe("uncommitted");
  });

  it("is ahead when a commit exists here and nowhere else", () => {
    expect(toLocalRepositoryState(inputs({ hasCommitsAhead: true }))).toBe("ahead");
  });

  it("says uncommitted before ahead, because committing is the nearer action", () => {
    expect(
      toLocalRepositoryState(inputs({ hasUncommittedChanges: true, hasCommitsAhead: true })),
    ).toBe("uncommitted");
  });

  it("says pushing rather than either, while one is in flight", () => {
    // Something is being done about it, which is what a person needs to know.
    expect(toLocalRepositoryState(inputs({ hasCommitsAhead: true, isPushing: true }))).toBe(
      "pushing",
    );
  });

  it("says unreachable rather than uncommitted when the last push could not be made", () => {
    // "Uncommitted" would suggest committing is enough. It is not — the reason
    // the work has not travelled is the failure.
    //
    // One case rather than two: an error and a quota are different facts about
    // a remote and the same fact about a working copy, and the boundary
    // collapses them before this ever sees them.
    expect(
      toLocalRepositoryState(inputs({ hasUncommittedChanges: true, lastPush: "unreachable" })),
    ).toBe("unreachable");
  });

  it("says not connected when the last push found no live connection", () => {
    expect(
      toLocalRepositoryState(inputs({ hasCommitsAhead: true, lastPush: "not-connected" })),
    ).toBe("not-connected");
  });

  it("says behind when the remote rejected the push", () => {
    // Git's own account of it: updates were rejected because the remote holds
    // work this copy does not.
    expect(toLocalRepositoryState(inputs({ lastPush: "rejected" }))).toBe("behind");
  });

  it("says conflicted above everything, including a push that then succeeded", () => {
    // Work was lost. Nothing competes with that — least of all a later push
    // landing, which would otherwise paint the indicator clean over the top of
    // commands that never made it.
    expect(toLocalRepositoryState(inputs({ droppedOnRebase: 2, lastPush: "pushed" }))).toBe(
      "conflicted",
    );

    expect(toLocalRepositoryState(inputs({ droppedOnRebase: 1, isPushing: true }))).toBe(
      "conflicted",
    );
  });

  it("asks for attention only where a person can do something", () => {
    // Neither ordinary state qualifies. Painting editing as a problem trains
    // people to ignore the indicator that has to work when it matters.
    expect(needsAttention("saved")).toBe(false);
    expect(needsAttention("uncommitted")).toBe(false);
    expect(needsAttention("ahead")).toBe(false);
    expect(needsAttention("pushing")).toBe(false);
    expect(needsAttention("behind")).toBe(false);
    expect(needsAttention("conflicted")).toBe(true);
    expect(needsAttention("unreachable")).toBe(true);
    expect(needsAttention("not-connected")).toBe(true);
  });
});
