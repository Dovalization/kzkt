import { describe, expect, it, vi } from "vitest";

import { replayCommits } from "@/git-provider/push";

import type { CommitRequest, CommitResult, GitProviderPort } from "@/git-provider/port";
import type { ReplayCommit } from "@/git-provider/push";
import type { Repository } from "@/git-provider/repository";

/**
 * Replaying local commits onto a remote branch.
 *
 * The two properties that matter are ORDER — each commit parented on the one
 * the provider just returned — and what happens when one does not land. A
 * partial push is a real state here, because replay is N writes through an API
 * that moves the ref each time, and reporting it as a plain failure would tell
 * somebody nothing arrived when some of it did. `docs/MILESTONE-33.md`
 */

const REPOSITORY: Repository = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
};

const commit = (localOid: string, message: string): ReplayCommit => ({
  localOid,
  message,
  files: [{ path: "checkout.design.yaml", text: `# ${message}\n` }],
  deletions: [],
});

/**
 * A provider that answers in sequence, and remembers what it was asked.
 *
 * Only the three members replay touches are real; the rest throw, so a change
 * that starts calling one says so rather than reading `undefined`.
 */
const port = (answers: CommitResult[], hasBranch = true) => {
  const writeCommit = vi.fn(
    async (_repository: Repository, _branch: string, _request: CommitRequest) =>
      Promise.resolve(answers.shift() ?? { kind: "failed" as const, reason: "no answer left" }),
  );
  const createBranch = vi.fn(async () => Promise.resolve({ kind: "created" as const }));
  const readHead = vi.fn(async () => Promise.resolve(hasBranch ? "remote-0" : undefined));
  const refuse = () => {
    throw new Error("replay should not reach this");
  };

  return {
    port: {
      writeCommit,
      createBranch,
      readHead,
      listRepositories: refuse,
      listTree: refuse,
      readFile: refuse,
    } as unknown as GitProviderPort,
    writeCommit,
    createBranch,
    readHead,
  };
};

const landed = (sha: string): CommitResult => ({ kind: "committed", sha });

describe("replaying commits onto a branch", () => {
  it("parents each commit on the one before it", async () => {
    const fake = port([landed("remote-1"), landed("remote-2")]);

    const result = await replayCommits(
      fake.port,
      REPOSITORY,
      "main",
      [commit("local-1", "first"), commit("local-2", "second")],
      "remote-0",
    );

    expect(result).toEqual({
      kind: "pushed",
      landed: [
        { localOid: "local-1", sha: "remote-1" },
        { localOid: "local-2", sha: "remote-2" },
      ],
    });
    // The chain, which is what makes this a replay rather than two writes of
    // the same thing.
    expect(fake.writeCommit.mock.calls.map((call) => call[2].parentSha)).toEqual([
      "remote-0",
      "remote-1",
    ]);
  });

  it("sends each commit under its own message", async () => {
    const fake = port([landed("remote-1"), landed("remote-2")]);

    await replayCommits(
      fake.port,
      REPOSITORY,
      "main",
      [commit("local-1", "raise capacity"), commit("local-2", "and again")],
      "remote-0",
    );

    expect(fake.writeCommit.mock.calls.map((call) => call[2].message)).toEqual([
      "raise capacity",
      "and again",
    ]);
  });

  it("stops at the first refusal, and says what arrived before it", async () => {
    const fake = port([landed("remote-1"), { kind: "rate-limited", retryAfterMs: 60_000 }]);

    const result = await replayCommits(
      fake.port,
      REPOSITORY,
      "main",
      [commit("local-1", "first"), commit("local-2", "second"), commit("local-3", "third")],
      "remote-0",
    );

    // Not "nothing happened": the remote holds the prefix, and the next attempt
    // has to resume from there rather than send it again.
    expect(result).toEqual({
      kind: "refused",
      landed: [{ localOid: "local-1", sha: "remote-1" }],
      reason: { kind: "rate-limited", retryAfterMs: 60_000 },
    });
    // The third was never attempted — its parent is the one that was refused.
    expect(fake.writeCommit).toHaveBeenCalledTimes(2);
  });

  it("creates the branch on the remote when it is not there", async () => {
    const fake = port([landed("remote-1")], false);

    await replayCommits(
      fake.port,
      REPOSITORY,
      "sale-prep",
      [commit("local-1", "first")],
      "remote-0",
    );

    // Branching is free locally and invisible to the provider until now, so
    // the first push of a branch is the one that has to make it.
    expect(fake.createBranch).toHaveBeenCalledWith(REPOSITORY, "remote-0", "sale-prep");
  });

  it("does not touch the branch when the remote already has it", async () => {
    const fake = port([landed("remote-1")]);

    await replayCommits(fake.port, REPOSITORY, "main", [commit("local-1", "first")], "remote-0");

    expect(fake.createBranch).not.toHaveBeenCalled();
  });

  it("refuses the whole push when a branch cannot be created", async () => {
    const fake = port([landed("remote-1")], false);
    fake.createBranch.mockResolvedValue({ kind: "failed", reason: "not permitted" } as never);

    const result = await replayCommits(
      fake.port,
      REPOSITORY,
      "sale-prep",
      [commit("local-1", "first")],
      "remote-0",
    );

    expect(result).toEqual({
      kind: "refused",
      landed: [],
      reason: { kind: "failed", reason: "not permitted" },
    });
    expect(fake.writeCommit).not.toHaveBeenCalled();
  });

  it("refuses a commit that removes a file rather than sending a different one", async () => {
    const fake = port([landed("remote-1")]);
    const removing: ReplayCommit = {
      ...commit("local-1", "drop the old design"),
      deletions: ["legacy.design.yaml"],
    };

    const result = await replayCommits(fake.port, REPOSITORY, "main", [removing], "remote-0");

    // `CommitFile` is a path and text, so a deletion cannot be expressed. A
    // replay that skipped it would leave content on the remote that the local
    // commit deleted — which is worse than saying it cannot be pushed.
    expect(result.kind).toBe("refused");
    expect(result.kind === "refused" && result.reason).toEqual({
      kind: "failed",
      reason: "A commit removes legacy.design.yaml, which cannot be pushed yet.",
    });
    expect(fake.writeCommit).not.toHaveBeenCalled();
  });
});
