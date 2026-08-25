import { describe, expect, it } from "vitest";

import {
  type LocalRepositoryInputs,
  localRepositoryStateFrom,
  needsAttention,
} from "@/workspace/local-repository-state";

/**
 * Where a design's local repository stands.
 *
 * Moved here from `tests/git-provider-write.test.ts` with the type it covers:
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
  hasUnpushedCommits: false,
  isPushing: false,
  lastPush: undefined,
  droppedOnRebase: 0,
  ...over,
});

describe("where a design's local repository stands", () => {
  it("is saved when the tree, the last commit and the remote all agree", () => {
    expect(localRepositoryStateFrom(inputs())).toBe("saved");
  });

  it("is uncommitted when the working tree has edits no commit contains", () => {
    // Not a warning: this work is on a disk. What it lacks is a message and a
    // place in the history.
    expect(localRepositoryStateFrom(inputs({ hasUncommittedChanges: true }))).toBe("uncommitted");
  });

  it("is unpushed when a commit exists here and nowhere else", () => {
    expect(localRepositoryStateFrom(inputs({ hasUnpushedCommits: true }))).toBe("unpushed");
  });

  it("says uncommitted before unpushed, because committing is the nearer action", () => {
    expect(
      localRepositoryStateFrom(inputs({ hasUncommittedChanges: true, hasUnpushedCommits: true })),
    ).toBe("uncommitted");
  });

  it("says pushing rather than either, while one is in flight", () => {
    // Something is being done about it, which is what a person needs to know.
    expect(localRepositoryStateFrom(inputs({ hasUnpushedCommits: true, isPushing: true }))).toBe(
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
      localRepositoryStateFrom(inputs({ hasUncommittedChanges: true, lastPush: "unreachable" })),
    ).toBe("unreachable");
  });

  it("says behind when the remote rejected the push", () => {
    // Git's own account of it: updates were rejected because the remote holds
    // work this copy does not.
    expect(localRepositoryStateFrom(inputs({ lastPush: "rejected" }))).toBe("behind");
  });

  it("says conflicted above everything, including a push that then succeeded", () => {
    // Work was lost. Nothing competes with that — least of all a later push
    // landing, which would otherwise paint the indicator clean over the top of
    // commands that never made it.
    expect(localRepositoryStateFrom(inputs({ droppedOnRebase: 2, lastPush: "pushed" }))).toBe(
      "conflicted",
    );

    expect(localRepositoryStateFrom(inputs({ droppedOnRebase: 1, isPushing: true }))).toBe(
      "conflicted",
    );
  });

  it("asks for attention only where a person can do something", () => {
    // Neither ordinary state qualifies. Painting editing as a problem trains
    // people to ignore the indicator that has to work when it matters.
    expect(needsAttention("saved")).toBe(false);
    expect(needsAttention("uncommitted")).toBe(false);
    expect(needsAttention("unpushed")).toBe(false);
    expect(needsAttention("pushing")).toBe(false);
    expect(needsAttention("behind")).toBe(false);
    expect(needsAttention("conflicted")).toBe(true);
    expect(needsAttention("unreachable")).toBe(true);
  });
});
