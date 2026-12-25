import "fake-indexeddb/auto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type * as TreeFilesModule from "@/workspace/storage/tree-files";

const between = vi.hoisted(() => ({ run: async () => {} }));
vi.mock("@/workspace/storage/tree-files", async (importActual) => {
  const actual = await importActual<typeof TreeFilesModule>();
  return {
    ...actual,
    // The tree of the commit is ready, and the commit is not written yet.
    writeFolder: async (...args: Parameters<typeof actual.writeFolder>) => {
      const oid = await actual.writeFolder(...args);
      await between.run();
      return oid;
    },
  };
});

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid, readLog } from "@/workspace/storage/history";
import { createBranch, ensureOnBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import {
  initRepository,
  readChanges,
  readFileAt,
  writeFile,
} from "@/workspace/storage/working-tree";

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const MINE = "checkout.design.yaml";
const THEIRS = "orders.design.yaml";
const ID = "designs";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A step that goes on until `finish` is called, as one of another tab that is in the middle of it. */
const holdTurn = (workspaceId: string, repositoryId = ID) => {
  const step = { finish: () => {} };
  const done = runInRepositoryTurn(
    workspaceId,
    repositoryId,
    () =>
      new Promise<void>((resolve) => {
        step.finish = resolve;
      }),
  );
  return { step, done };
};

const openTwoDesigns = async (workspaceId: string) => {
  await initRepository(workspaceId, ID);
  await writeFile(workspaceId, ID, MINE, "mine: 1\n");
  await writeFile(workspaceId, ID, THEIRS, "theirs: 1\n");
  await commit(workspaceId, ID, "Add both", AUTHOR);
  return { fs: getWorkspaceFilesystem(workspaceId), dir: `/${ID}` };
};

const readHead = async (workspaceId: string) => {
  const head = (await readHeadOid(workspaceId, ID)) ?? "";
  return {
    log: (await readLog(workspaceId, ID)).map(({ message }) => message),
    mine: await readFileAt(workspaceId, ID, head, MINE),
    theirs: await readFileAt(workspaceId, ID, head, THEIRS),
    changes: await readChanges(workspaceId, ID),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each(["with Web Locks", "with no Web Locks"])("the turn of a repository, %s", (name) => {
  const setUp = () => {
    if (name === "with no Web Locks") vi.stubGlobal("navigator", {});
    return `turn-${name.replaceAll(" ", "-")}-${crypto.randomUUID()}`;
  };

  it("lets one step end before the next one starts, and no other repository waits", async () => {
    const workspaceId = setUp();
    const seen: string[] = [];
    const first = holdTurn(workspaceId);
    const second = runInRepositoryTurn(workspaceId, ID, async () => {
      seen.push("second");
    });
    await runInRepositoryTurn(workspaceId, "another", async () => {
      seen.push("another");
    });
    await settle();
    expect(seen).toEqual(["another"]);

    first.step.finish();
    await Promise.all([first.done, second]);
    expect(seen).toEqual(["another", "second"]);
  });

  it("goes to the next step after one that failed, and says what failed", async () => {
    const workspaceId = setUp();
    const failing = runInRepositoryTurn(workspaceId, ID, () => Promise.reject(new Error("full")));
    const next = runInRepositoryTurn(workspaceId, ID, () => Promise.resolve("done"));

    await expect(failing).rejects.toThrow("full");
    await expect(next).resolves.toBe("done");
  });

  it("puts two commits of two designs one on top of the other", async () => {
    const workspaceId = setUp();
    await openTwoDesigns(workspaceId);
    await writeFile(workspaceId, ID, MINE, "mine: 2\n");
    await writeFile(workspaceId, ID, THEIRS, "theirs: 2\n");

    await Promise.all([
      commit(workspaceId, ID, "Change mine", AUTHOR, MINE),
      commit(workspaceId, ID, "Change theirs", AUTHOR, THEIRS),
    ]);

    expect(await readHead(workspaceId)).toEqual({
      log: ["Change theirs", "Change mine", "Add both"],
      mine: "mine: 2\n",
      theirs: "theirs: 2\n",
      changes: [],
    });
  });
});

describe("a page that opens a design", () => {
  it("moves to the branch of its address when the step of the other tab has ended", async () => {
    const workspaceId = "a-page-that-arrives";
    await openTwoDesigns(workspaceId);
    await createBranch(workspaceId, ID, "plan");
    const other = holdTurn(workspaceId);

    const arrival = ensureOnBranch(workspaceId, ID, "main");
    await settle();
    expect(await readCurrentBranch(workspaceId, ID)).toBe("plan");

    other.step.finish();
    await other.done;
    expect(await arrival).toBe("moved");
    expect(await readCurrentBranch(workspaceId, ID)).toBe("main");
  });
});

describe("a repository whose other tab keeps no turn", () => {
  it("starts a step after ten seconds, where a tab that sleeps never lets go", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const workspaceId = "turn-of-a-sleeping-tab";
    const asleep = holdTurn(workspaceId);
    const seen = { isDone: false };
    const mine = runInRepositoryTurn(workspaceId, ID, async () => {
      seen.isDone = true;
    });

    await vi.advanceTimersByTimeAsync(9_000);
    expect(seen.isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    await mine;
    expect(seen.isDone).toBe(true);

    asleep.step.finish();
    await asleep.done;
  });

  it("makes a commit again on the branch that moved, with the files that came", async () => {
    const workspaceId = "a-branch-that-moves";
    const at = await openTwoDesigns(workspaceId);
    await writeFile(workspaceId, ID, MINE, "mine: 2\n");

    // The other tab takes a commit of somebody else, which changed the other design.
    between.run = async () => {
      between.run = async () => {};
      const { readTree, resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
        await import("isomorphic-git");
      const parent = await resolveRef({ ...at, ref: "HEAD" });
      const { tree: before } = await readTree({ ...at, oid: parent });
      const blob = await writeBlob({ ...at, blob: new TextEncoder().encode("theirs: 2\n") });
      const tree = await writeTree({
        ...at,
        tree: before.map((entry) => (entry.path === THEIRS ? { ...entry, oid: blob } : entry)),
      });
      const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
      const theirs = { tree, parent: [parent], author: who, committer: who, message: "Their work" };
      const value = await writeCommit({ ...at, commit: theirs });
      await writeRef({ ...at, ref: "refs/heads/main", value, force: true });
      await writeFile(workspaceId, ID, THEIRS, "theirs: 2\n");
    };
    await commit(workspaceId, ID, "Change mine", AUTHOR, MINE);

    expect(await readHead(workspaceId)).toEqual({
      log: ["Change mine", "Their work", "Add both"],
      mine: "mine: 2\n",
      theirs: "theirs: 2\n",
      changes: [],
    });
  });
});
