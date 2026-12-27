import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDesignStore } from "@/design/store";

import type * as RebaseModule from "@/workspace/storage/rebase";
import type * as RefsModule from "@/workspace/storage/refs";
import type * as RemoteModule from "@/workspace/storage/remote";
import type * as WorkingTreeModule from "@/workspace/storage/working-tree";
import type { Design } from "kzkt/design/design";
import type { FileSlip } from "kzkt/design/format/slips";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Another version of the design comes to a board that somebody works on: by a sync, by a switch of
 * branch, or by the choice of the version of the repository. What they do meanwhile is not lost.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";
const cloneSeed = { text: "" };

const openRepository = async (workspaceId: string, id: string) => {
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  return { fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}` };
};

vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  cloneRepository: async (workspaceId: string, id: string, _origin: unknown, branch: string) => {
    const { writeRef } = await import("isomorphic-git");
    const { commit } = await import("@/workspace/storage/history");
    const { initRepository, writeFile } = await import("@/workspace/storage/working-tree");
    await initRepository(workspaceId, id);
    await writeFile(workspaceId, id, DESIGN, cloneSeed.text);
    const value = (await commit(workspaceId, id, "Add checkout", AUTHOR)) ?? "";
    const ref = `refs/remotes/origin/${branch}`;
    await writeRef({ ...(await openRepository(workspaceId, id)), ref, value, force: true });
  },
  // A test moves the tracking ref itself, which is all that a fetch does to this copy.
  fetchRemote: async () => {
    await fetching.during();
  },
  pushBranch: () => Promise.reject(new Error("The remote refused the push.")),
  isPreMigration: async () => false,
}));

/** Holds a step of git open, as a deep history or a slow disk does. */
const gates = vi.hoisted(() => {
  const open = new Map<string, () => void>();
  const waiting = new Map<string, Promise<void>>();
  /** Steps that only the first caller waits at. */
  const once = new Set<string>();
  return {
    hold: (name: string, isOnce = false) => {
      if (isOnce) once.add(name);
      waiting.set(
        name,
        new Promise((resolve) => {
          open.set(name, resolve);
        }),
      );
    },
    release: (name: string) => {
      waiting.delete(name);
      open.get(name)?.();
    },
    reached: new Set<string>(),
    pass: async (name: string) => {
      if (!waiting.has(name)) return;
      gates.reached.add(name);
      const gate = waiting.get(name);
      if (once.delete(name)) waiting.delete(name);
      await gate;
    },
  };
});
/** A read that takes longer than a write which was asked for after it. */
const reads = vi.hoisted(() => ({ delayMs: 0 }));
/** The steps that the disk refuses: a write, and the last one of a checkout. */
const refused = vi.hoisted(() => new Set<"write" | "checkout">());
vi.mock("@/workspace/storage/working-tree", async (importActual) => {
  const actual = await importActual<typeof WorkingTreeModule>();
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      if (reads.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, reads.delayMs));
      return await actual.readFile(...args);
    },
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      if (refused.has("write")) throw new DOMException("There is no space.", "QuotaExceededError");
      await gates.pass("write");
      calls.write += 1;
      await actual.writeFile(...args);
    },
    readChanges: async (...args: Parameters<typeof actual.readChanges>) => {
      calls.status += 1;
      return await actual.readChanges(...args);
    },
  };
});
/** A log whose commits are not on disk yet reads as empty, and so counts nothing. */
const countFaults = vi.hoisted(() => ({ isHistoryMissing: false }));
/** What happens while a fetch downloads. */
const fetching = vi.hoisted(() => ({ during: async () => {} }));
vi.mock("@/workspace/storage/rebase", async (importActual) => {
  const actual = await importActual<typeof RebaseModule>();
  return {
    ...actual,
    applyRebase: async (...args: Parameters<typeof actual.applyRebase>) => {
      await gates.pass("reset");
      await actual.applyRebase(...args);
    },
    takeRemoteVersion: async (...args: Parameters<typeof actual.takeRemoteVersion>) => {
      await gates.pass("reset");
      await actual.takeRemoteVersion(...args);
    },
  };
});
/** How often each count walked the histories, and how often the design was written. */
const calls = vi.hoisted(() => ({ ahead: 0, behind: 0, write: 0, status: 0 }));
vi.mock("@/workspace/storage/refs", async (importActual) => {
  const actual = await importActual<typeof RefsModule>();
  return {
    ...actual,
    countCommitsAhead: async (...args: Parameters<typeof actual.countCommitsAhead>) => {
      calls.ahead += 1;
      return await actual.countCommitsAhead(...args);
    },
    countCommitsBehind: async (...args: Parameters<typeof actual.countCommitsBehind>) => {
      calls.behind += 1;
      if (countFaults.isHistoryMissing) {
        await gates.pass("count");
        return 0;
      }
      return await actual.countCommitsBehind(...args);
    },
    readRemoteReachableOids: async (...args: Parameters<typeof actual.readRemoteReachableOids>) => {
      await gates.pass("logs");
      return await actual.readRemoteReachableOids(...args);
    },
    checkoutBranch: async (...args: Parameters<typeof actual.checkoutBranch>) => {
      await gates.pass("checkout");
      await actual.checkoutBranch(...args);
      if (refused.has("checkout")) throw new Error("The disk refused the last write.");
    },
  };
});

import { bindRepository } from "@/components/canvas/repository-binding";
import { hasWorkUnderTheirs } from "@/components/canvas/repository-snapshot";
import { createUnwrittenEdits } from "@/components/canvas/unwritten-edits";
import { waitForPendingWrites } from "@/shared/infra/unload-warning";
import { toRepositoryId } from "@/workspace/repository";
import { commit, readLog } from "@/workspace/storage/history";
import { readListedDesigns } from "@/workspace/storage/listed-designs";
import { checkoutBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { readChanges, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { LocalRepositorySnapshot } from "@/components/canvas/repository-binding";

const ADDRESS = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
} as const;

const mount = async () => {
  const workspaceId = (expect.getState().currentTestName ?? "").replace(/[^a-z0-9]+/gi, "-");
  const design = buildSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id ?? "";
  const workload = buildDefaultWorkload(nodeId);
  const store = createDesignStore(design, workload);
  const toText = (each: Design, traffic: WorkloadInput = workload) =>
    toDesignText(toDesignDocument(each, traffic));
  cloneSeed.text = toText(design);

  const repositoryId = toRepositoryId(ADDRESS);
  const remote = {
    ...ADDRESS,
    branch: "main",
    defaultBranch: "main",
    headSha: "a".repeat(40),
    text: cloneSeed.text,
  };
  const seen: LocalRepositorySnapshot[] = [];
  const onNotApplied = vi.fn<(labels: readonly string[]) => void>();
  const home = { repositoryId, workspaceId, designPath: DESIGN, author: AUTHOR, remote };
  const unwritten = createUnwrittenEdits(store, onNotApplied);
  const onSlips = vi.fn<(slips: readonly FileSlip[]) => void>();
  const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }), {
    unwritten,
    onSlips,
  });
  await binding.ready;

  /** What a fetch brings when somebody else pushed: a commit that this branch does not have. */
  const pushTheirs = async (text: string) => {
    const { resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
      await import("isomorphic-git");
    const at = await openRepository(workspaceId, repositoryId);
    const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
    const blob = await writeBlob({ ...at, blob: new TextEncoder().encode(text) });
    const tree = await writeTree({
      ...at,
      tree: [{ mode: "100644", path: DESIGN, oid: blob, type: "blob" }],
    });
    const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
    const commit = { tree, parent: [parent], author: who, committer: who, message: "their work" };
    const value = await writeCommit({ ...at, commit });
    await writeRef({ ...at, ref: "refs/remotes/origin/main", value, force: true });
  };
  const setLabel = (label: string) => {
    store.getState().dispatch({ op: "setNodeLabel", nodeId, label }, "named the client");
  };
  /** The replicas field: each key press is one dispatch, and all of them are one step of undo. */
  const typeReplicas = (replicas: number) => {
    const label = `scaled to ${replicas.toString()}`;
    const command = { op: "setReplicas", nodeId, replicas } as const;
    store.getState().dispatch(command, label, { coalesceKey: `replicas:${nodeId}` });
  };
  const findReplicas = () =>
    store.getState().design.nodes.find((node) => node.id === nodeId)?.replicas;
  const expectOnDisk = async (text: string) => {
    await vi.waitFor(async () => {
      expect(await readDisk()).toContain(text);
    });
  };
  /** A commit and a push that landed. */
  const commitAndPush = async () => {
    const { writeRef } = await import("isomorphic-git");
    const value = (await commit(workspaceId, repositoryId, "Mine", AUTHOR)) ?? "";
    const at = await openRepository(workspaceId, repositoryId);
    await writeRef({ ...at, ref: "refs/remotes/origin/main", value, force: true });
  };
  /** Does `edit` while a sync has the version of the repository in its hands. */
  const syncDuring = async (edit: () => void) => {
    gates.hold("logs");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("logs"));
    edit();
    gates.release("logs");
    return await syncing;
  };
  const readDisk = async () => (await readFile(workspaceId, repositoryId, DESIGN)) ?? "";
  const findLabel = () => store.getState().design.nodes.find((node) => node.id === nodeId)?.label;

  return {
    store,
    binding,
    seen,
    design,
    toText,
    pushTheirs,
    setLabel,
    readDisk,
    findLabel,
    onNotApplied,
    onSlips,
    unwritten,
    home,
    workload,
    nodeId,
    typeReplicas,
    findReplicas,
    expectOnDisk,
    commitAndPush,
    syncDuring,
  };
};

afterEach(() => {
  gates.reached.clear();
  reads.delayMs = 0;
  refused.clear();
  fetching.during = async () => {};
  countFaults.isHistoryMissing = false;
});

describe("a write of the design while another tab is in the middle of a step", () => {
  const holdTurn = (workspaceId: string, repositoryId: string) => {
    const step = { finish: () => {} };
    const done = runInRepositoryTurn(
      workspaceId,
      repositoryId,
      () =>
        new Promise<void>((resolve) => {
          step.finish = resolve;
        }),
    );
    return {
      finish: async () => {
        step.finish();
        await done;
      },
    };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

  it("waits, for an edit", async () => {
    const { binding, home, setLabel, readDisk, expectOnDisk } = await mount();
    const other = holdTurn(home.workspaceId, home.repositoryId);
    setLabel("after theirs");
    await settle();
    expect(await readDisk()).not.toContain("after theirs");

    await other.finish();
    await expectOnDisk("after theirs");
    binding.stop();
  });

  it("waits, for a commit that takes an edit whose write failed", async () => {
    const { binding, seen, home, setLabel, readDisk } = await mount();
    refused.add("write");
    setLabel("after theirs");
    await vi.waitFor(() => expect(seen.at(-1)?.failure).toBeDefined());
    refused.clear();

    const other = holdTurn(home.workspaceId, home.repositoryId);
    const committing = binding.commit("Name it");
    await settle();
    expect(await readDisk()).not.toContain("after theirs");

    await other.finish();
    await committing;
    expect(await readDisk()).toContain("after theirs");
    expect(seen.at(-1)?.changes).toEqual([]);
    binding.stop();
  });

  it("gives the turn back where the disk hangs, and is still on its way", async () => {
    const { binding, home, setLabel, expectOnDisk } = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    gates.hold("write", true);
    setLabel("slow");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));
    const seen = { isLanded: false };
    const landing = waitForPendingWrites().then(() => {
      seen.isLanded = true;
    });
    const theirs = runInRepositoryTurn(home.workspaceId, home.repositoryId, () =>
      Promise.resolve("done"),
    );
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    expect(await theirs).toBe("done");
    await settle();
    expect(seen.isLanded).toBe(false);

    gates.release("write");
    await landing;
    await expectOnDisk("slow");
    binding.stop();
  });

  it("waits, for a board that goes over its file", async () => {
    const { store, binding, home, setLabel, readDisk } = await mount();
    await binding.drain();
    setLabel("after theirs");
    const { remote: _, ...localHome } = home;
    const other = holdTurn(home.workspaceId, home.repositoryId);
    const next = bindRepository(store, localHome, () => undefined, {
      unwritten: createUnwrittenEdits(store),
      keepsStore: true,
    });
    await settle();
    expect(await readDisk()).not.toContain("after theirs");

    await other.finish();
    await next.ready;
    expect(await readDisk()).toContain("after theirs");
    next.stop();
  });
});

describe("two people who work on two designs of one repository", () => {
  const OTHER = "systems/orders.design.yaml";

  /** The board has one design, and the repository has another one beside it. */
  const mountBeside = async () => {
    const board = await mount();
    const { workspaceId, repositoryId } = board.home;
    const others = (title: string) => board.toText({ ...board.design, title });
    await writeFile(workspaceId, repositoryId, OTHER, others("Orders"));
    await board.commitAndPush();
    await board.binding.sync();
    const at = await openRepository(workspaceId, repositoryId);

    /** What a fetch brings: the two designs, as somebody else pushed them. */
    const pushBoth = async (mineText: string, otherText: string) => {
      const { resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
        await import("isomorphic-git");
      const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
      const toEntry = async (path: string, text: string) => {
        const oid = await writeBlob({ ...at, blob: new TextEncoder().encode(text) });
        return { mode: "100644", path, oid, type: "blob" as const };
      };
      const systems = await writeTree({
        ...at,
        tree: [await toEntry("orders.design.yaml", otherText)],
      });
      const tree = await writeTree({
        ...at,
        tree: [
          await toEntry(DESIGN, mineText),
          { mode: "040000", path: "systems", oid: systems, type: "tree" },
        ],
      });
      const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
      const commitOfTheirs = { tree, parent: [parent], author: who, committer: who, message: "x" };
      const value = await writeCommit({ ...at, commit: commitOfTheirs });
      await writeRef({ ...at, ref: "refs/remotes/origin/main", value, force: true });
      return value;
    };
    /** The folder of the other design is a file in what somebody else pushed. */
    const pushFolderAsFile = async () => {
      const { readBlob, resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
        await import("isomorphic-git");
      const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
      const { oid: here } = await readBlob({ ...at, oid: parent, filepath: DESIGN });
      const file = await writeBlob({ ...at, blob: new TextEncoder().encode("now a file\n") });
      const tree = await writeTree({
        ...at,
        tree: [
          { mode: "100644", path: DESIGN, oid: here, type: "blob" },
          { mode: "100644", path: "systems", oid: file, type: "blob" },
        ],
      });
      const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
      const theirs = { tree, parent: [parent], author: who, committer: who, message: "x" };
      const value = await writeCommit({ ...at, commit: theirs });
      await writeRef({ ...at, ref: "refs/remotes/origin/main", value, force: true });
      return value;
    };
    const commitOther = async (title: string, message: string) => {
      await writeFile(workspaceId, repositoryId, OTHER, others(title));
      await commit(workspaceId, repositoryId, message, AUTHOR, OTHER);
    };
    const readOther = async () => (await readFile(workspaceId, repositoryId, OTHER)) ?? "";
    const listMessages = async () =>
      (await readLog(workspaceId, repositoryId)).map(({ message }) => message);
    return { ...board, others, pushBoth, pushFolderAsFile, commitOther, readOther, listMessages };
  };

  it("brings theirs under an edit of mine that is not committed, with no question", async () => {
    const { binding, store, seen, setLabel, expectOnDisk, readDisk, ...repository } =
      await mountBeside();
    setLabel("mine");
    await expectOnDisk("mine");
    const theirOid = await repository.pushBoth(
      repository.toText(repository.design),
      repository.others("Orders by Bea"),
    );

    expect(await binding.sync()).toBe("updated");
    expect(await repository.readOther()).toContain("Orders by Bea");
    expect(await readDisk()).toContain("mine");
    expect(repository.findLabel()).toBe("mine");
    expect(store.getState().undoable).toHaveLength(1);
    expect(seen.at(-1)).toMatchObject({ head: theirOid, incoming: 0, commitsAhead: 0 });
    expect(seen.at(-1)?.changes).toEqual([{ path: DESIGN, kind: "modified" }]);
    expect(seen.at(-1)?.diverged).toBeUndefined();
    binding.stop();
  });

  it("puts my commits on top of theirs, each with its message", async () => {
    const { binding, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("one");
    await expectOnDisk("one");
    await binding.commit("First of mine");
    setLabel("two");
    await expectOnDisk("two");
    await binding.commit("Second of mine");
    const theirOid = await repository.pushBoth(
      repository.toText(repository.design),
      repository.others("Orders by Bea"),
    );

    expect(await binding.sync()).toBe("updated");
    expect((await repository.listMessages()).slice(0, 3)).toEqual([
      "Second of mine",
      "First of mine",
      "x",
    ]);
    expect(await repository.readOther()).toContain("Orders by Bea");
    expect(await repository.readDisk()).toContain("two");
    expect(seen.at(-1)).toMatchObject({ commitsAhead: 2, incoming: 0, changes: [] });
    const { resolveRef } = await import("isomorphic-git");
    const at = await openRepository(repository.home.workspaceId, repository.home.repositoryId);
    expect(await resolveRef({ ...at, ref: "refs/remotes/origin/main" })).toBe(theirOid);
    binding.stop();
  });

  it.each(["takeTheirs", "replayOntoTheirs"] as const)(
    "%s takes my commits on the other design along, and its changes that are not committed",
    async (answer) => {
      const { binding, store, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
      await repository.commitOther("Orders by me", "Mine on orders");
      setLabel("mine");
      await expectOnDisk("mine");
      await binding.commit("Mine here");
      const { workspaceId, repositoryId } = repository.home;
      await writeFile(workspaceId, repositoryId, OTHER, repository.others("Orders, half done"));
      await repository.pushBoth(
        repository.toText({ ...repository.design, title: "Theirs" }),
        repository.others("Orders"),
      );
      expect(await binding.sync()).toBe("diverged");

      await binding[answer]();

      expect(store.getState().design.title).toBe("Theirs");
      expect(await repository.readOther()).toContain("Orders, half done");
      const messages = await repository.listMessages();
      expect(messages).toContain("Mine on orders");
      expect(messages).not.toContain("Mine here");
      expect(seen.at(-1)?.changes).toEqual([]);
      expect(seen.at(-1)?.otherChanges).toEqual([{ path: OTHER, kind: "modified" }]);
      expect(repository.findLabel()).toBe(answer === "takeTheirs" ? undefined : "mine");
      binding.stop();
    },
  );

  it.each([
    ["in a commit", 1],
    ["not committed", 0],
  ])(
    "changes nothing where both changed the other design, mine %s",
    async (_name, commitsAhead) => {
      const { binding, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
      const { workspaceId, repositoryId } = repository.home;
      if (commitsAhead > 0) await repository.commitOther("Orders by me", "Mine on orders");
      else await writeFile(workspaceId, repositoryId, OTHER, repository.others("Orders by me"));
      setLabel("mine");
      await expectOnDisk("mine");
      await repository.pushBoth(
        repository.toText(repository.design),
        repository.others("Orders by Bea"),
      );

      const refusal = { code: "other-design-differs", facts: { designName: "systems/orders" } };
      await expect(binding.sync()).rejects.toMatchObject(refusal);
      expect(await repository.readOther()).toContain("Orders by me");
      expect(repository.findLabel()).toBe("mine");
      expect(seen.at(-1)).toMatchObject({
        commitsAhead,
        incoming: 1,
        failure: { step: "sync", error: { code: "other-design-differs" } },
      });
      expect(seen.at(-1)?.diverged).toBeUndefined();
      binding.stop();
    },
  );

  it("is whole after a write that the disk refused at any moment, and a second try", async () => {
    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    const { binding, home, setLabel, expectOnDisk, ...repository } = await mountBeside();
    const disk = getWorkspaceFilesystem(home.workspaceId).promises;
    const write = disk.writeFile.bind(disk);
    setLabel("in a commit");
    await expectOnDisk("in a commit");
    await binding.commit("Mine");
    const titles: string[] = [];
    const outcomes: unknown[] = [];

    // Each round brings a new version. The disk is full from one write later than in the round before.
    for (const round of Array.from({ length: 12 }, (_, index) => index)) {
      setLabel(`not committed ${round.toString()}`);
      await expectOnDisk(`not committed ${round.toString()}`);
      const title = `Orders ${round.toString()}`;
      await repository.pushBoth(repository.toText(repository.design), repository.others(title));
      const refusing = { writes: 0 };
      const spy = vi.spyOn(disk, "writeFile").mockImplementation(async (...args) => {
        refusing.writes += 1;
        if (refusing.writes > round) throw new Error("There is no space.");
        await write(...(args as Parameters<typeof write>));
      });
      const first = await binding.sync().catch(() => "refused");
      spy.mockRestore();

      // What a page that is loaded now would find: my commit, and my edit on disk.
      expect(await repository.listMessages()).toContain("Mine");
      expect(await repository.readDisk()).toContain(`not committed ${round.toString()}`);
      const second = await binding.sync();
      titles.push(/^title: (.*)$/m.exec(await repository.readOther())?.[1] ?? "none");
      outcomes.push([first, second]);
      expect(await readChanges(home.workspaceId, home.repositoryId)).toEqual([
        { path: DESIGN, kind: "modified" },
      ]);
      expect(await repository.listMessages()).toContain("Mine");
    }

    expect(titles).toEqual(titles.map((_, round) => `Orders ${round.toString()}`));
    expect(outcomes.flat()).toContain("refused");
    expect(outcomes.flat()).not.toContain("diverged");
    binding.stop();
  });

  it("gives a way out where both changed another design as well", async () => {
    const { binding, store, setLabel, expectOnDisk, ...repository } = await mountBeside();
    await repository.commitOther("Orders by me", "Mine on orders");
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine here");
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders by Bea"),
    );
    expect(await binding.sync()).toBe("diverged");

    const { kept, otherDesigns } = await binding.takeTheirs();
    expect(otherDesigns).toEqual(["systems/orders"]);
    expect(store.getState().design.title).toBe("Theirs");
    expect(await repository.readOther()).toContain("Orders by Bea");
    const { log } = await import("isomorphic-git");
    const at = await openRepository(repository.home.workspaceId, repository.home.repositoryId);
    const messages = (await log({ ...at, ref: kept ?? "" })).map(({ commit: { message } }) =>
      message.trim(),
    );
    expect(messages.slice(0, 2)).toEqual(["Mine here", "Mine on orders"]);
    binding.stop();
  });

  it("offers their version beside an uncommitted change of another design, and not over mine", async () => {
    const { binding, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("mine");
    await expectOnDisk("mine");
    const { workspaceId, repositoryId } = repository.home;
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders"),
    );
    expect(await binding.sync()).toBe("diverged");
    expect(seen.at(-1)).toSatisfy(hasWorkUnderTheirs);

    await binding.commit("Mine here");
    await writeFile(workspaceId, repositoryId, OTHER, repository.others("Not committed"));
    expect(await binding.sync()).toBe("diverged");
    expect(seen.at(-1)?.otherChanges).toEqual([{ path: OTHER, kind: "modified" }]);
    expect(seen.at(-1)).not.toSatisfy(hasWorkUnderTheirs);

    await binding.takeTheirs();
    expect(await repository.readOther()).toContain("Not committed");
    binding.stop();
  });

  it("does not take the whole of theirs over an uncommitted change of another design", async () => {
    const third = "third.design.yaml";
    const { binding, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
    await repository.commitOther("Orders by me", "Mine on orders");
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine here");
    const { workspaceId, repositoryId } = repository.home;
    await writeFile(workspaceId, repositoryId, third, repository.others("Not committed"));
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders by Bea"),
    );
    expect(await binding.sync()).toBe("diverged");

    for (const answer of ["takeTheirs", "replayOntoTheirs"] as const) {
      await expect(binding[answer]()).rejects.toMatchObject({
        code: "other-design-uncommitted",
        facts: { designName: "third" },
      });
    }
    expect(await readFile(workspaceId, repositoryId, third)).toContain("Not committed");
    expect(await repository.readOther()).toContain("Orders by me");
    expect(repository.findLabel()).toBe("mine");
    expect(seen.at(-1)?.diverged).toBeDefined();
    binding.stop();
  });

  it("does not take theirs onto a branch that another tab moved the files to", async () => {
    const { binding, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine here");
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders"),
    );
    expect(await binding.sync()).toBe("diverged");
    const { branch } = await import("isomorphic-git");
    const { workspaceId, repositoryId } = repository.home;
    const at = await openRepository(workspaceId, repositoryId);
    await branch({ ...at, ref: "moved", checkout: true });

    await expect(binding.takeTheirs()).rejects.toMatchObject({ code: "change-in-progress" });
    expect(await repository.readDisk()).toContain("mine");
    expect(await readCurrentBranch(workspaceId, repositoryId)).toBe("moved");
    binding.stop();
  });

  it("puts their version of the design on the board, under a commit of mine on another one", async () => {
    const { binding, store, setLabel, expectOnDisk, ...repository } = await mountBeside();
    await repository.commitOther("Orders by me", "Mine on orders");
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders"),
    );

    expect(await binding.sync()).toBe("updated");
    expect(store.getState().design.title).toBe("Theirs");
    setLabel("next");
    await expectOnDisk("next");
    expect(await repository.readDisk()).toContain("title: Theirs");
    binding.stop();
  });

  it("closes the question when a later version of theirs leaves nothing to ask", async () => {
    const { binding, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine here");
    await repository.pushBoth(
      repository.toText({ ...repository.design, title: "Theirs" }),
      repository.others("Orders"),
    );
    expect(await binding.sync()).toBe("diverged");
    // They took it back, and changed the other design.
    await repository.pushBoth(
      repository.toText(repository.design),
      repository.others("Orders by Bea"),
    );

    expect(await binding.sync()).toBe("updated");
    expect(seen.at(-1)).toMatchObject({ commitsAhead: 1, incoming: 0, changes: [] });
    expect(seen.at(-1)?.diverged).toBeUndefined();
    expect(seen.at(-1)?.failure).toBeUndefined();
    binding.stop();
  });

  it("asks here where a design of mine is in a folder that they made a file", async () => {
    const { binding, home, store, ...repository } = await mountBeside();
    const { workspaceId, repositoryId } = home;
    const added = "systems/new.design.yaml";
    await writeFile(workspaceId, repositoryId, added, repository.others("New"));
    await commit(workspaceId, repositoryId, "Add one", AUTHOR, added);
    const { readBlob, resolveRef } = await import("isomorphic-git");
    const at = await openRepository(workspaceId, repositoryId);
    await repository.pushFolderAsFile();

    expect(await binding.sync()).toBe("diverged");
    expect(await readFile(workspaceId, repositoryId, added)).toContain("New");
    const { kept, otherDesigns } = await binding.takeTheirs();
    expect(otherDesigns).toEqual(["systems/new"]);
    expect(await readFile(workspaceId, repositoryId, "systems")).toBe("now a file\n");
    const { blob } = await readBlob({
      ...at,
      oid: await resolveRef({ ...at, ref: kept ?? "" }),
      filepath: added,
    });
    expect(new TextDecoder().decode(blob)).toContain("New");
    expect(store.getState().design.title).toBe(repository.design.title);
    binding.stop();
  });

  it("takes a folder that they made a file, with nothing of mine", async () => {
    const { binding, seen, home, ...repository } = await mountBeside();
    const head = await repository.pushFolderAsFile();

    expect(await binding.sync()).toBe("updated");
    expect(await readFile(home.workspaceId, home.repositoryId, "systems")).toBe("now a file\n");
    expect(seen.at(-1)).toMatchObject({ head, changes: [], incoming: 0 });
    binding.stop();
  });

  /** A second board, on the other design, as another tab has it. */
  const openOther = async (board: Awaited<ReturnType<typeof mountBeside>>) => {
    const store = createDesignStore({ ...board.design, title: "Orders" }, board.workload);
    const seen: LocalRepositorySnapshot[] = [];
    const home = { ...board.home, designPath: OTHER };
    const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }), {
      unwritten: createUnwrittenEdits(store),
    });
    await binding.ready;
    const setLabel = (label: string) => {
      const command = { op: "setNodeLabel", nodeId: board.nodeId, label } as const;
      store.getState().dispatch(command, "named");
    };
    return { store, seen, binding, setLabel };
  };

  it("commits the design on the board, and leaves the half-done one of another tab", async () => {
    const board = await mountBeside();
    const other = await openOther(board);
    other.setLabel("half done");
    await vi.waitFor(async () => {
      expect(await board.readOther()).toContain("half done");
    });
    board.setLabel("mine");
    await board.expectOnDisk("mine");
    await vi.waitFor(() => {
      expect(board.seen.at(-1)?.changes).toEqual([{ path: DESIGN, kind: "modified" }]);
    });
    await board.binding.readAgain();
    expect(board.seen.at(-1)?.otherChanges).toEqual([{ path: OTHER, kind: "modified" }]);
    await board.binding.commit("Mine here");

    expect(board.seen.at(-1)).toMatchObject({ changes: [], commitsAhead: 1 });
    const { workspaceId, repositoryId } = board.home;
    expect(await readChanges(workspaceId, repositoryId)).toEqual([
      { path: OTHER, kind: "modified" },
    ]);
    expect(await board.readOther()).toContain("half done");
    await other.binding.commit("Mine there");
    expect(await readChanges(workspaceId, repositoryId)).toEqual([]);
    expect((await board.listMessages()).slice(0, 2)).toEqual(["Mine there", "Mine here"]);
    board.binding.stop();
    other.binding.stop();
  });

  it("has nothing to commit where only another design has changes", async () => {
    const board = await mountBeside();
    const { workspaceId, repositoryId } = board.home;
    await writeFile(workspaceId, repositoryId, OTHER, board.others("Half done"));

    expect(await board.binding.commit("Nothing")).toBe(false);
    expect(await board.listMessages()).not.toContain("Nothing");
    expect(await board.readOther()).toContain("Half done");
    board.binding.stop();
  });

  it("names the other design whose changes a switch would write over", async () => {
    const board = await mountBeside();
    const { workspaceId, repositoryId } = board.home;
    await board.binding.startBranch("sale");
    await writeFile(workspaceId, repositoryId, OTHER, board.others("Half done"));

    await expect(board.binding.switchTo("main")).rejects.toMatchObject({
      code: "other-design-uncommitted",
      facts: { designName: "systems/orders" },
    });
    expect(await board.readOther()).toContain("Half done");
    board.binding.stop();
  });

  it("does not undo theirs from a tab that was open before another tab brought it", async () => {
    const board = await mountBeside();
    const other = await openOther(board);
    board.setLabel("mine");
    await board.expectOnDisk("mine");
    await board.binding.commit("Mine here");
    await board.pushBoth(board.toText(board.design), board.others("Orders by Bea"));
    expect(await board.binding.sync()).toBe("updated");

    other.setLabel("mine too");
    await vi.waitFor(async () => {
      expect(await board.readOther()).toContain("mine too");
    });
    expect(await board.readOther()).toContain("title: Orders by Bea");
    expect(other.store.getState().design.title).toBe("Orders by Bea");
    board.binding.stop();
    other.binding.stop();
  });

  it("does not undo theirs with an edit that was on its way to the file as it came", async () => {
    const board = await mountBeside();
    const other = await openOther(board);
    await board.pushBoth(board.toText(board.design), board.others("Orders by Bea"));

    gates.hold("write", true);
    other.setLabel("mine too");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));
    const syncing = board.binding.sync().catch(() => "refused");
    await new Promise((resolve) => setTimeout(resolve, 100));
    gates.release("write");
    await syncing;

    // The sync found the edit, and left the choice to the person.
    expect(await board.readOther()).toContain("mine too");
    await other.binding.readAgain();
    expect(other.seen.at(-1)).toMatchObject({ incoming: 1 });
    board.binding.stop();
    other.binding.stop();
  });

  it.each(["sync", "readAgain"] as const)(
    "shows in a tab what another tab brought, after %s",
    async (step) => {
      const board = await mountBeside();
      const other = await openOther(board);
      await board.pushBoth(board.toText(board.design), board.others("Orders by Bea"));
      expect(await board.binding.sync()).toBe("updated");
      expect(other.store.getState().design.title).toBe("Orders");

      await other.binding[step]();
      expect(other.store.getState().design.title).toBe("Orders by Bea");
      expect(other.seen.at(-1)?.changes).toEqual([]);
      board.binding.stop();
      other.binding.stop();
    },
  );

  it("does not write over a file that another tab left unreadable", async () => {
    const board = await mountBeside();
    const other = await openOther(board);
    const { workspaceId, repositoryId } = board.home;
    const broken = slip(board.others("Orders"));
    await writeFile(workspaceId, repositoryId, OTHER, broken);
    other.setLabel("mine");

    await vi.waitFor(() => {
      expect(other.seen.at(-1)?.failure?.error.code).toBe("version-unreadable");
    });
    expect(await board.readOther()).toBe(broken);
    expect(other.store.getState().design.nodes[0]?.label).toBe("mine");
    board.binding.stop();
    other.binding.stop();
  });

  it("offers their version again after the disk refused it halfway", async () => {
    const { binding, store, seen, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine here");
    const { workspaceId, repositoryId } = repository.home;
    const theirs = repository.toText({ ...repository.design, title: "Theirs" });
    await repository.pushBoth(theirs, repository.others("Orders"));
    expect(await binding.sync()).toBe("diverged");
    await writeFile(workspaceId, repositoryId, DESIGN, theirs);

    expect(await binding.sync()).toBe("diverged");
    expect(seen.at(-1)?.changes).toEqual([{ path: DESIGN, kind: "modified" }]);
    expect(seen.at(-1)).not.toSatisfy(hasWorkUnderTheirs);
    await binding.takeTheirs();
    expect(store.getState().design.title).toBe("Theirs");
    expect(seen.at(-1)).toMatchObject({ changes: [], commitsAhead: 0, incoming: 0 });
    binding.stop();
  });

  it("leaves the older steps of undo, also for an edit that is made meanwhile", async () => {
    const { binding, store, setLabel, expectOnDisk, ...repository } = await mountBeside();
    setLabel("one");
    await expectOnDisk("one");
    await repository.pushBoth(
      repository.toText(repository.design),
      repository.others("Orders by Bea"),
    );
    gates.hold("reset");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("reset"));
    setLabel("two");
    gates.release("reset");
    await syncing;

    expect(repository.findLabel()).toBe("two");
    store.getState().undo();
    expect(repository.findLabel()).toBe("one");
    store.getState().undo();
    expect(repository.findLabel()).toBeUndefined();
    binding.stop();
  });

  it("takes a design that they deleted out, and keeps one that I added", async () => {
    const { binding, home, setLabel, expectOnDisk, ...repository } = await mountBeside();
    const added = "added.design.yaml";
    await writeFile(home.workspaceId, home.repositoryId, added, repository.others("Added"));
    await commit(home.workspaceId, home.repositoryId, "Add one", AUTHOR, added);
    setLabel("mine");
    await expectOnDisk("mine");
    // Their commit has this design only.
    await repository.pushTheirs(repository.toText(repository.design));

    expect(await binding.sync()).toBe("updated");
    expect(await readFile(home.workspaceId, home.repositoryId, OTHER)).toBeUndefined();
    expect(await readFile(home.workspaceId, home.repositoryId, added)).toContain("Added");
    expect(await repository.readDisk()).toContain("mine");
    binding.stop();
  });
});

describe("a design that the list of the repository shows with a newer title", () => {
  const openAgain = async (board: Awaited<ReturnType<typeof mount>>) => {
    const store = createDesignStore(board.design, board.workload);
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(store, board.home, (snapshot) => seen.push({ ...snapshot }), {
      unwritten: createUnwrittenEdits(store),
    });
    await binding.ready;
    return { store, seen, binding };
  };
  const listTitles = async ({ home }: Awaited<ReturnType<typeof mount>>) =>
    (await readListedDesigns(home.workspaceId, home.repositoryId, "main")).map(
      ({ text }) => /^title: (.*)$/m.exec(text)?.[1],
    );

  it("has it on the board when it opens", async () => {
    const board = await mount();
    board.binding.stop();
    await board.pushTheirs(board.toText({ ...board.design, title: "Title by Bea" }));
    expect(await listTitles(board)).toEqual(["Title by Bea"]);
    expect(await board.readDisk()).not.toContain("Title by Bea");

    const { store, seen, binding } = await openAgain(board);
    expect(store.getState().design.title).toBe("Title by Bea");
    expect(seen.at(-1)).toMatchObject({ incoming: 0, changes: [] });
    binding.stop();
  });

  it("has it when it opens, also where a commit of mine on another design is not pushed", async () => {
    const board = await mount();
    board.binding.stop();
    const { workspaceId, repositoryId } = board.home;
    await writeFile(workspaceId, repositoryId, "orders.design.yaml", board.toText(board.design));
    await commit(workspaceId, repositoryId, "Mine on orders", AUTHOR);
    await board.pushTheirs(board.toText({ ...board.design, title: "Title by Bea" }));
    expect(await listTitles(board)).toContain("Title by Bea");

    const { store, seen, binding } = await openAgain(board);
    expect(store.getState().design.title).toBe("Title by Bea");
    expect(seen.at(-1)?.diverged).toBeUndefined();
    binding.stop();
  });
});

describe("a sync that takes the version of the repository", () => {
  it("keeps an edit that is made while it runs, on the board, on disk and in undo", async () => {
    const { store, binding, seen, design, toText, pushTheirs, setLabel, readDisk, findLabel } =
      await mount();
    await pushTheirs(toText({ ...design, title: "Theirs" }));

    gates.hold("logs");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("logs"));
    setLabel("typed meanwhile");
    gates.release("logs");
    expect(await syncing).toBe("updated");

    expect(store.getState().design.title).toBe("Theirs");
    expect(findLabel()).toBe("typed meanwhile");
    expect(store.getState().undoable).toHaveLength(1);
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    expect(await readDisk()).toContain("typed meanwhile");
    expect(await readDisk()).toContain("title: Theirs");
    binding.stop();
  });

  it("says which edit does not apply on the version that came", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { binding, toText, pushTheirs, setLabel, onNotApplied } = await mount();
    // Their version has another node in place of the one that is edited here.
    await pushTheirs(toText({ ...buildSeedDesign(() => crypto.randomUUID()), title: "Theirs" }));

    gates.hold("logs");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("logs"));
    setLabel("typed meanwhile");
    gates.release("logs");
    await syncing;

    expect(onNotApplied).toHaveBeenCalledWith(["named the client"]);
    binding.stop();
  });
});

describe("a switch of branch", () => {
  it("keeps an edit that is made while the files change", async () => {
    const { binding, seen, setLabel, readDisk, findLabel } = await mount();
    await binding.startBranch("other");

    gates.hold("checkout");
    const switching = binding.switchTo("main");
    await vi.waitFor(() => expect(gates.reached).toContain("checkout"));
    setLabel("typed meanwhile");
    gates.release("checkout");
    await switching;

    expect(findLabel()).toBe("typed meanwhile");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    expect(seen.at(-1)?.branch).toBe("main");
    expect(await readDisk()).toContain("typed meanwhile");
    binding.stop();
  });
});

/** Somebody edits the file on GitHub: a new title, and one slip, a number as text. */
const slip = (text: string) =>
  text.replace(/^title: .*$/m, "title: Renamed there").replace(/replicas: 1$/m, 'replicas: "3"');

describe("a version that this build cannot read", () => {
  it("stops the sync with its reason, and replaces nothing", async () => {
    const { store, binding, seen, design, toText, pushTheirs, setLabel, readDisk } = await mount();
    const before = await readDisk();
    await pushTheirs(slip(toText(design)));

    await expect(binding.sync()).rejects.toMatchObject({
      code: "version-unreadable",
      facts: { branch: "main" },
      said: expect.stringContaining("replicas") as string,
    });

    expect(await readDisk()).toBe(before);
    expect(store.getState().design.title).toBe(design.title);
    expect(seen.at(-1)).toMatchObject({
      incoming: 1,
      failure: { step: "sync", error: { code: "version-unreadable" } },
    });

    // An edit and a commit here build on the old version, so a push of them is refused.
    setLabel("mine");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    expect(await readDisk()).toContain("mine");

    // It is repaired there, and the two versions can be compared.
    await pushTheirs(toText({ ...design, title: "Repaired" }));
    expect(await binding.sync()).toBe("diverged");
    expect(seen.at(-1)?.diverged?.text).toContain("Repaired");
    binding.stop();
  });

  it("does not stop the design here from opening", async () => {
    const { binding, seen, design, toText, pushTheirs, home, ...board } = await mount();
    board.setLabel("not committed");
    await board.expectOnDisk("not committed");
    await pushTheirs(slip(toText(design)));
    await binding.drain();

    const again = createDesignStore(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    const reopened = bindRepository(again, home, (snapshot) => seen.push({ ...snapshot }), {
      unwritten: createUnwrittenEdits(again),
    });
    await reopened.ready;

    expect(again.getState().design.nodes[0]?.label).toBe("not committed");
    expect(seen.at(-1)?.failure?.error.code).toBe("version-unreadable");
    reopened.stop();
  });

  it("stops a switch to the branch that has it", async () => {
    const { binding, seen, design, toText, home, readDisk } = await mount();
    await binding.startBranch("other");
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, slip(toText(design)));
    await commit(home.workspaceId, home.repositoryId, "A slip", AUTHOR);
    await checkoutBranch(home.workspaceId, home.repositoryId, "main");
    const before = await readDisk();

    await expect(binding.switchTo("other")).rejects.toMatchObject({
      code: "version-unreadable",
      facts: { branch: "other" },
    });

    expect(await readDisk()).toBe(before);
    expect(await readCurrentBranch(home.workspaceId, home.repositoryId)).toBe("main");
    expect(seen.at(-1)?.failure).toBeUndefined();
    binding.stop();
  });
});

describe("work that writes over the files, asked for while the panel does not know of an edit", () => {
  it("refuses a switch for an edit that was made a moment ago", async () => {
    const { binding, setLabel, readDisk, findLabel } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");

    setLabel("typed just now");
    const switching = binding.switchTo("other");
    await expect(switching).rejects.toMatchObject({
      code: "uncommitted-changes",
      facts: { branch: "main" },
    });

    expect(findLabel()).toBe("typed just now");
    expect(await readDisk()).toContain("typed just now");
    binding.stop();
  });

  it("refuses it for an edit that is made while the switch waits for its turn", async () => {
    const { binding, setLabel, findLabel } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");

    const switching = binding.switchTo("other");
    setLabel("typed while it waits");

    await expect(switching).rejects.toMatchObject({ code: "uncommitted-changes" });
    expect(findLabel()).toBe("typed while it waits");
    binding.stop();
  });

  it("refuses a switch, a branch from another one, and their version, for an edit of another tab", async () => {
    const { binding, seen, design, toText, pushTheirs, home, readDisk } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");
    await pushTheirs(toText({ ...design, title: "Theirs" }));
    const otherTab = toText({ ...design, title: "Edited in another tab" });
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, otherTab);
    expect(seen.at(-1)?.changes).toEqual([]);

    const refusal = { code: "uncommitted-changes" };
    await expect(binding.switchTo("other")).rejects.toMatchObject(refusal);
    await expect(binding.startBranch("third", "other")).rejects.toMatchObject(refusal);
    expect(await binding.sync()).toBe("diverged");
    await expect(binding.takeTheirs()).rejects.toMatchObject(refusal);
    await expect(binding.replayOntoTheirs()).rejects.toMatchObject(refusal);

    expect(await readDisk()).toBe(otherTab);
    expect(seen.at(-1)?.changes).toHaveLength(1);
    binding.stop();
  });

  it("refuses a branch from the one that the panel shows, where another tab has moved the files", async () => {
    const { binding, seen, design, toText, home, readDisk } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");
    await checkoutBranch(home.workspaceId, home.repositoryId, "other");
    const otherTab = toText({ ...design, title: "Edited in another tab" });
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, otherTab);
    expect(seen.at(-1)?.branch).toBe("main");

    const refusal = { code: "uncommitted-changes", facts: { branch: "main" } };
    await expect(binding.startBranch("third", "main")).rejects.toMatchObject({
      ...refusal,
      facts: { branch: "other" },
    });

    expect(await readDisk()).toBe(otherTab);
    binding.stop();
  });

  it("puts an edit whose write failed in the files, so that there is something to commit", async () => {
    const { binding, seen, setLabel, findLabel, expectOnDisk } = await mount();
    await binding.startBranch("other");
    refused.add("write");
    setLabel("not on disk");
    await vi.waitFor(() => expect(seen.at(-1)?.failure).toBeDefined());

    // While the disk refuses it, the reason is the disk.
    await expect(binding.switchTo("main")).rejects.toThrow("no space");
    refused.clear();
    await expect(binding.switchTo("main")).rejects.toMatchObject({ code: "uncommitted-changes" });

    expect(seen.at(-1)?.changes).toHaveLength(1);
    expect(findLabel()).toBe("not on disk");
    await expectOnDisk("not on disk");
    binding.stop();
  });

  it("puts the design of the other branch on the board, where a new branch starts from it", async () => {
    const { store, binding, seen, design, toText, home } = await mount();
    await binding.startBranch("other");
    const text = toText({ ...design, title: "On the other branch" });
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, text);
    await commit(home.workspaceId, home.repositoryId, "Another title", AUTHOR);
    await binding.switchTo("main");
    expect(store.getState().design.title).toBe(design.title);

    await binding.startBranch("third", "other");

    expect(store.getState().design.title).toBe("On the other branch");
    expect(seen.at(-1)?.branch).toBe("third");
    binding.stop();
  });
});

describe("the cost of an edit", () => {
  it("is a look at its own design, and at no other file", async () => {
    const { binding, home, seen, design, toText, setLabel, expectOnDisk } = await mount();
    const other = "orders.design.yaml";
    await writeFile(home.workspaceId, home.repositoryId, other, toText(design));
    await binding.readAgain();
    const before = calls.status;

    for (const label of ["one", "two"]) {
      setLabel(label);
      await expectOnDisk(label);
      await vi.waitFor(() => expect(seen.at(-1)?.uncommittedText).toContain(label));
    }
    expect(calls.status).toBe(before);
    expect(seen.at(-1)).toMatchObject({
      state: "uncommitted",
      changes: [{ path: DESIGN, kind: "modified" }],
      otherChanges: [{ path: other, kind: "added" }],
    });
    binding.stop();
  });

  it("ends with no change where the text is as it was committed", async () => {
    const { binding, store, seen, setLabel, expectOnDisk } = await mount();
    setLabel("one");
    await expectOnDisk("one");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    store.getState().undo();
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("saved"));
    expect(seen.at(-1)).toMatchObject({ changes: [], uncommittedText: undefined });
    binding.stop();
  });

  it("is a look at everything where another tab has moved the branch", async () => {
    const { binding, home, seen, setLabel, expectOnDisk } = await mount();
    const { branch } = await import("isomorphic-git");
    const at = await openRepository(home.workspaceId, home.repositoryId);
    await branch({ ...at, ref: "sale", checkout: true });

    setLabel("one");
    await expectOnDisk("one");
    await vi.waitFor(() => expect(seen.at(-1)?.branch).toBe("sale"));
    expect(seen.at(-1)?.branches).toContain("sale");
    binding.stop();
  });

  it("compares with the last commit, also straight after it", async () => {
    const { binding, seen, setLabel, expectOnDisk } = await mount();
    setLabel("one");
    await expectOnDisk("one");
    await binding.commit("One");
    expect(seen.at(-1)?.changes).toEqual([]);
    setLabel("two");
    await vi.waitFor(() => expect(seen.at(-1)?.changes).toHaveLength(1));
    setLabel("one");
    await vi.waitFor(() => expect(seen.at(-1)?.changes).toEqual([]));
    binding.stop();
  });

  it("is no walk of the history, until a commit or a fetch moves a branch", async () => {
    const { binding, seen, design, toText, pushTheirs, setLabel, expectOnDisk } = await mount();
    setLabel("one");
    await expectOnDisk("one");
    await binding.commit("Mine");
    expect(seen.at(-1)).toMatchObject({ commitsAhead: 1, incoming: 0 });

    const before = { ...calls };
    for (const label of ["two", "three", "four"]) {
      setLabel(label);
      await expectOnDisk(label);
    }
    expect({ ahead: calls.ahead, behind: calls.behind }).toEqual({
      ahead: before.ahead,
      behind: before.behind,
    });
    await binding.sync();
    expect(seen.at(-1)).toMatchObject({ commitsAhead: 1, incoming: 0 });

    await pushTheirs(toText({ ...design, title: "Theirs" }));
    await binding.sync();
    await binding.commit("Mine again");
    expect(seen.at(-1)).toMatchObject({ commitsAhead: 2, incoming: 1 });
    binding.stop();
  });

  it("counts again after a fetch, which moves a branch before its commits are on disk", async () => {
    const { binding, seen, design, toText, pushTheirs, setLabel, expectOnDisk } = await mount();
    await pushTheirs(toText({ ...design, title: "Theirs" }));
    countFaults.isHistoryMissing = true;
    fetching.during = async () => {
      setLabel("typed during the download");
      await expectOnDisk("typed during the download");
      await vi.waitFor(() => expect(calls.behind).toBeGreaterThan(0));
      countFaults.isHistoryMissing = false;
    };
    calls.behind = 0;
    await binding.sync();
    expect(seen.at(-1)).toMatchObject({ incoming: 1 });
    setLabel("typed after it");
    await expectOnDisk("typed after it");

    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ incoming: 1 }));
    binding.stop();
  });

  it("does not keep a count that began during a fetch and ended after it", async () => {
    const { binding, seen, design, toText, pushTheirs, setLabel, expectOnDisk } = await mount();
    await pushTheirs(toText({ ...design, title: "Theirs" }));
    fetching.during = async () => {
      countFaults.isHistoryMissing = true;
      gates.hold("count", true);
      setLabel("typed during the download");
      await vi.waitFor(() => expect(gates.reached).toContain("count"));
      countFaults.isHistoryMissing = false;
    };
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("count"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    gates.release("count");
    await syncing;
    setLabel("typed after it");
    await expectOnDisk("typed after it");

    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ incoming: 1 }));
    binding.stop();
  });

  it("sees a commit that another branch of the remote got", async () => {
    const { binding, seen, setLabel, expectOnDisk, home } = await mount();
    setLabel("one");
    await expectOnDisk("one");
    await binding.commit("Mine");
    expect(seen.at(-1)?.commitsAhead).toBe(1);

    const { resolveRef, writeRef } = await import("isomorphic-git");
    const at = await openRepository(home.workspaceId, home.repositoryId);
    const value = await resolveRef({ ...at, ref: "HEAD" });
    await writeRef({ ...at, ref: "refs/remotes/origin/review", value, force: true });
    await binding.sync();

    expect(seen.at(-1)?.commitsAhead).toBe(0);
    binding.stop();
  });

  it("is one write or two for a whole drag", async () => {
    const { binding, typeReplicas, readDisk } = await mount();
    calls.write = 0;
    for (const replicas of Array.from({ length: 100 }, (_, index) => index + 2)) {
      typeReplicas(replicas);
    }
    await binding.drain();

    expect(calls.write).toBeLessThanOrEqual(2);
    expect(await readDisk()).toContain("replicas: 101");
  });

  it("is nothing for a file that is only opened, however somebody wrote it", async () => {
    const { binding, design, toText, home, readDisk } = await mount();
    await binding.drain();
    const byHand = `# Checked with the team\n${toText({ ...design, title: "By hand" })}`;
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, byHand);

    const store = createDesignStore(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    const unwritten = createUnwrittenEdits(store);
    const opened = bindRepository(store, home, () => undefined, { unwritten });
    await opened.ready;
    await opened.drain();

    expect(store.getState().design.title).toBe("By hand");
    expect(await readDisk()).toBe(byHand);
  });
});

describe("a commit, pressed while an edit waits to be written", () => {
  it("has the edit in it", async () => {
    const { binding, home, setLabel } = await mount();
    gates.hold("write");
    setLabel("typed before the commit");
    const committing = binding.commit("Mine");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));
    gates.release("write");
    await committing;

    const { readFileAt } = await import("@/workspace/storage/working-tree");
    const { readHeadOid } = await import("@/workspace/storage/history");
    const head = (await readHeadOid(home.workspaceId, home.repositoryId)) ?? "";
    expect(await readFileAt(home.workspaceId, home.repositoryId, head, DESIGN)).toContain(
      "typed before the commit",
    );
    binding.stop();
  });
});

describe("a commit after a write that failed", () => {
  it("has the edit, or is refused with the reason of the disk", async () => {
    const { binding, home, seen, setLabel, expectOnDisk, readDisk, findLabel } = await mount();
    const { readFileAt } = await import("@/workspace/storage/working-tree");
    const { readHeadOid } = await import("@/workspace/storage/history");
    const readHead = async () =>
      (await readHeadOid(home.workspaceId, home.repositoryId).then((oid) =>
        readFileAt(home.workspaceId, home.repositoryId, oid ?? "", DESIGN),
      )) ?? "";
    setLabel("first");
    await expectOnDisk("first");
    refused.add("write");
    setLabel("second");
    await vi.waitFor(() => expect(seen.at(-1)?.failure).toBeDefined());

    await expect(binding.commit("Mine")).rejects.toThrow("no space");
    expect(await readHead()).not.toContain("first");

    refused.clear();
    await binding.commit("Mine");
    expect(await readHead()).toContain("second");
    expect(await readDisk()).toContain("second");
    expect(findLabel()).toBe("second");
    binding.stop();
  });
});

describe("cards that only this copy moved, and a version that arrives", () => {
  it("keep their places on disk too", async () => {
    const { binding, store, design, nodeId, toText, pushTheirs, expectOnDisk } = await mount();
    store.getState().dispatch({ op: "move", nodeId, to: { x: 4321, y: 88 } }, "moved it");
    await expectOnDisk("4321");
    await pushTheirs(toText({ ...design, title: "Theirs" }));

    expect(await binding.sync()).toBe("updated");
    await binding.drain();

    expect(store.getState().design.title).toBe("Theirs");
    await expectOnDisk("title: Theirs");
    await expectOnDisk("4321");
  });
});

describe("a switch that fails after the files changed", () => {
  it("leaves the board and the panel on the branch that the files are on", async () => {
    const { store, binding, seen, design, toText, home, setLabel, readDisk, expectOnDisk } =
      await mount();
    await binding.startBranch("other");
    const text = toText({ ...design, title: "On the other branch" });
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, text);
    await commit(home.workspaceId, home.repositoryId, "Another title", AUTHOR);
    await binding.switchTo("main");

    refused.add("checkout");
    await expect(binding.switchTo("other")).rejects.toThrow("refused the last write");
    refused.clear();

    expect(store.getState().design.title).toBe("On the other branch");
    expect(seen.at(-1)?.branch).toBe("other");
    setLabel("the next edit");
    await expectOnDisk("the next edit");
    expect(await readDisk()).toContain("title: On the other branch");
    binding.stop();
  });
});

describe("a page that goes while the remote answers", () => {
  it("changes no file after it has let go of the design", async () => {
    const { binding, design, toText, pushTheirs, home, readDisk } = await mount();
    const before = await readDisk();
    fetching.during = async () => {
      await gates.pass("fetch");
      await pushTheirs(toText({ ...design, title: "Theirs" }));
    };
    gates.hold("fetch");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("fetch"));
    await binding.drain();

    gates.release("fetch");
    expect(await syncing).toBe("stopped");
    expect(await readDisk()).toBe(before);

    // The next page has the old text, and takes their version by its own sync, on its board too.
    fetching.during = async () => {};
    const store = createDesignStore(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    const next = bindRepository(store, home, () => undefined, {
      unwritten: createUnwrittenEdits(store),
    });
    await next.ready;
    expect(store.getState().design.title).toBe("Theirs");
    expect(await readDisk()).toContain("title: Theirs");
    next.stop();
  });

  it("refuses what is asked for after it, and finishes an answer that it has begun", async () => {
    const { binding, store, design, toText, pushTheirs, home, setLabel, expectOnDisk } =
      await mount();
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine");
    await pushTheirs(toText({ ...design, title: "Theirs" }));
    expect(await binding.sync()).toBe("diverged");

    gates.hold("reset");
    const replaying = binding.replayOntoTheirs();
    await vi.waitFor(() => expect(gates.reached).toContain("reset"));
    const draining = binding.drain();
    gates.release("reset");
    await draining;
    await replaying;

    expect(store.getState().design.title).toBe("Theirs");
    const { readFileAt } = await import("@/workspace/storage/working-tree");
    const { readHeadOid } = await import("@/workspace/storage/history");
    const head = (await readHeadOid(home.workspaceId, home.repositoryId)) ?? "";
    expect(await readFileAt(home.workspaceId, home.repositoryId, head, DESIGN)).toContain("mine");
    await expect(binding.startBranch("later")).rejects.toMatchObject({
      code: "change-in-progress",
    });
  });
});

describe("a second binding of the same board", () => {
  it("does not touch the files before the writes of the first one ended", async () => {
    const { store, binding, home, unwritten, setLabel, expectOnDisk } = await mount();
    gates.hold("write");
    setLabel("typed");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));

    const report = vi.fn();
    const second = bindRepository(store, home, report, { unwritten, after: binding.drain() });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(report).not.toHaveBeenCalled();

    gates.release("write");
    await second.ready;
    expect(report).toHaveBeenCalled();
    await expectOnDisk("typed");
    second.stop();
  });

  it("keeps the edits that wait behind a write which does not end", async () => {
    const { store, binding, home, unwritten, setLabel, findLabel, readDisk, expectOnDisk } =
      await mount();
    setLabel("first");
    await expectOnDisk("first");
    gates.hold("write", true);
    setLabel("second");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));
    setLabel("third");

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const next = bindRepository(store, home, () => undefined, {
      unwritten,
      after: binding.drain(),
    });
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    await next.ready;
    expect(findLabel()).toBe("third");
    setLabel("fourth");
    await expectOnDisk("fourth");

    // The write that hung lands now, with its older text.
    gates.release("write");
    await binding.drain();
    await next.drain();
    expect(findLabel()).toBe("fourth");
    expect(await readDisk()).toContain("fourth");
  });

  it("writes again after a write that hung and then put its older text on disk", async () => {
    const { store, binding, home, unwritten, setLabel, readDisk, expectOnDisk } = await mount();
    gates.hold("write", true);
    setLabel("older");
    await vi.waitFor(() => expect(gates.reached).toContain("write"));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const next = bindRepository(store, home, () => undefined, {
      unwritten,
      after: binding.drain(),
    });
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    await next.ready;
    setLabel("newer");
    await expectOnDisk("newer");
    await next.drain();

    gates.release("write");
    await binding.drain();
    expect(await readDisk()).toContain("newer");
  });

  it("does not wait for ever for a first one that hangs", async () => {
    const { store, binding, home, unwritten } = await mount();
    binding.stop();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });

    const second = bindRepository(store, home, () => undefined, {
      unwritten,
      after: new Promise(() => {}),
    });
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();

    await expect(second.ready).resolves.toBeUndefined();
    second.stop();
  });
});

describe("a field that somebody goes on typing in", () => {
  it("keeps the last key press while a sync runs", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    board.typeReplicas(12);
    await board.expectOnDisk("replicas: 12");
    await board.commitAndPush();
    await pushTheirs(toText({ ...store.getState().design, title: "Theirs" }));

    expect(
      await board.syncDuring(() => {
        board.typeReplicas(120);
      }),
    ).toBe("updated");

    expect(store.getState().design.title).toBe("Theirs");
    expect(board.findReplicas()).toBe(120);
    await board.expectOnDisk("replicas: 120");
    store.getState().undo();
    expect(board.findReplicas()).toBe(12);
    expect(design.nodes[0]?.replicas).toBe(1);
    binding.stop();
  });

  it("keeps the last key press while a switch changes the files", async () => {
    const { binding, home, ...board } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");
    board.typeReplicas(12);
    await board.expectOnDisk("replicas: 12");
    await commit(home.workspaceId, home.repositoryId, "Mine", AUTHOR);

    gates.hold("checkout");
    const switching = binding.switchTo("other");
    await vi.waitFor(() => expect(gates.reached).toContain("checkout"));
    board.typeReplicas(120);
    gates.release("checkout");
    await switching;

    expect(board.findReplicas()).toBe(120);
    await board.expectOnDisk("replicas: 120");
    binding.stop();
  });

  it("keeps an undo of it, and not the key press that the undo took back", async () => {
    const { binding, store, toText, pushTheirs, ...board } = await mount();
    board.typeReplicas(12);
    await board.expectOnDisk("replicas: 12");
    await board.commitAndPush();
    await pushTheirs(toText({ ...store.getState().design, title: "Theirs" }));

    await board.syncDuring(() => {
      board.typeReplicas(120);
      store.getState().undo();
    });

    expect(board.findReplicas()).toBe(1);
    store.getState().redo();
    expect(board.findReplicas()).toBe(120);
    binding.stop();
  });

  it("keeps it a step of undo after an undo and a redo of it", async () => {
    const { binding, store, toText, pushTheirs, ...board } = await mount();
    board.typeReplicas(12);
    await board.expectOnDisk("replicas: 12");
    await board.commitAndPush();
    await pushTheirs(toText({ ...store.getState().design, title: "Theirs" }));

    await board.syncDuring(() => {
      board.typeReplicas(120);
      store.getState().undo();
      store.getState().redo();
    });

    expect(board.findReplicas()).toBe(120);
    store.getState().undo();
    expect(board.findReplicas()).toBe(1);
    binding.stop();
  });
});

describe("a line that nothing reads, in a version that arrives", () => {
  const withSlip = (text: string) => text.replace(/^title: .*$/m, "title: Theirs\ncolour: red");
  const SAID = [expect.objectContaining({ written: "colour" })];

  it("is said for a sync and for the answers of the conflict dialog", async () => {
    const { binding, design, toText, pushTheirs, onSlips, setLabel, expectOnDisk } = await mount();
    await pushTheirs(withSlip(toText(design)));
    expect(await binding.sync()).toBe("updated");
    expect(onSlips).toHaveBeenLastCalledWith(SAID);

    onSlips.mockClear();
    setLabel("mine");
    await expectOnDisk("mine");
    await binding.commit("Mine");
    await pushTheirs(withSlip(toText({ ...design, scenarioId: "checkout.fan-out" })));
    expect(await binding.sync()).toBe("diverged");
    expect(onSlips).not.toHaveBeenCalled();
    await binding.replayOntoTheirs();
    expect(onSlips).toHaveBeenLastCalledWith(SAID);
    binding.stop();
  });

  it("is said for a switch of branch", async () => {
    const { binding, design, toText, home, onSlips } = await mount();
    await binding.startBranch("other");
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, withSlip(toText(design)));
    await commit(home.workspaceId, home.repositoryId, "A slip", AUTHOR);
    await binding.switchTo("main");
    onSlips.mockClear();

    await binding.switchTo("other");
    expect(onSlips).toHaveBeenCalledWith(SAID);
    binding.stop();
  });

  it("is said for a file that another tab brought", async () => {
    const { binding, design, toText, home, onSlips, setLabel, expectOnDisk } = await mount();
    onSlips.mockClear();
    await writeFile(home.workspaceId, home.repositoryId, DESIGN, withSlip(toText(design)));

    setLabel("mine");
    await expectOnDisk("mine");
    expect(onSlips).toHaveBeenCalledWith(SAID);
    await expectOnDisk("title: Theirs");
    binding.stop();
  });
});

describe("a switch that takes its turn after a sync", () => {
  it("is refused for the edit that was made during the sync", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    await binding.startBranch("other");
    await binding.switchTo("main");
    await pushTheirs(toText({ ...design, title: "Theirs" }));

    gates.hold("logs");
    const syncing = binding.sync();
    await vi.waitFor(() => expect(gates.reached).toContain("logs"));
    // It takes its turn after the sync, and before the edit is written.
    const switching = binding.switchTo("other");
    switching.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    board.setLabel("typed meanwhile");
    gates.release("logs");
    await syncing;
    await expect(switching).rejects.toMatchObject({ code: "uncommitted-changes" });

    expect(store.getState().design.title).toBe("Theirs");
    expect(board.findLabel()).toBe("typed meanwhile");
    await board.expectOnDisk("typed meanwhile");
    binding.stop();
  });
});

describe("the traffic, changed while a sync runs", () => {
  const renameClasses = (workload: WorkloadInput, label: string): WorkloadInput => ({
    ...workload,
    requestClasses: workload.requestClasses.map((each) => ({ ...each, label })),
  });

  it("stays where their version did not change it", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    await pushTheirs(toText({ ...design, title: "Theirs" }));

    await board.syncDuring(() => {
      store.getState().setWorkload({ ...board.workload, rps: 3000 });
    });

    expect(store.getState().design.title).toBe("Theirs");
    expect(store.getState().workload.rps).toBe(3000);
    await board.expectOnDisk("rps: 3000");
    expect(board.onNotApplied).not.toHaveBeenCalled();
    binding.stop();
  });

  it("gives way to a change of theirs, and says so", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    const theirs = renameClasses(board.workload, "Renamed there");
    await pushTheirs(toText({ ...design, title: "Theirs" }, theirs));

    await board.syncDuring(() => {
      store.getState().setWorkload({ ...board.workload, rps: 3000 });
    });

    expect(store.getState().workload).toEqual(theirs);
    expect(board.onNotApplied).toHaveBeenCalledWith(["changed the traffic"]);
    binding.stop();
  });

  const addClass = (store: ReturnType<typeof createDesignStore>, nodeId: string) => {
    const { workload } = store.getState();
    const added = { id: "batch", label: "Batch", entryNodeId: nodeId, traffic: { share: 0 } };
    store.getState().setWorkload({
      ...workload,
      requestClasses: [...workload.requestClasses, added],
    });
  };
  const listClasses = (store: ReturnType<typeof createDesignStore>) =>
    store.getState().workload.requestClasses.map((each) => each.id);

  it("loses a request class again when it is undone after the sync", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    await pushTheirs(toText({ ...design, title: "Theirs" }));

    await board.syncDuring(() => {
      addClass(store, board.nodeId);
    });
    expect(listClasses(store)).toEqual(["default", "batch"]);

    store.getState().undo();
    expect(listClasses(store)).toEqual(["default"]);
    store.getState().redo();
    expect(listClasses(store)).toEqual(["default", "batch"]);
    binding.stop();
  });

  it("names a request class that gave way with the traffic", async () => {
    const { binding, store, design, toText, pushTheirs, ...board } = await mount();
    await pushTheirs(toText(design, renameClasses(board.workload, "Renamed there")));

    await board.syncDuring(() => {
      addClass(store, board.nodeId);
    });

    expect(listClasses(store)).toEqual(["default"]);
    expect(store.getState().undoable).toEqual([]);
    expect(board.onNotApplied).toHaveBeenCalledWith([expect.stringContaining("Batch")]);
    binding.stop();
  });
});

describe("undo and redo, used while a sync runs", () => {
  it("stay what they are: an undo can be redone, and a new title is no step", async () => {
    const { binding, store, toText, pushTheirs, ...board } = await mount();
    board.setLabel("mine");
    await board.expectOnDisk("mine");
    await board.commitAndPush();
    await pushTheirs(toText({ ...store.getState().design, title: "Theirs" }));

    await board.syncDuring(() => {
      store.getState().undo();
      store
        .getState()
        .dispatch({ op: "setTitle", title: "New title" }, "renamed", { skipUndo: true });
    });

    expect(board.findLabel()).toBeUndefined();
    expect(store.getState().design.title).toBe("New title");
    expect(store.getState().undoable).toEqual([]);
    store.getState().redo();
    expect(board.findLabel()).toBe("mine");
    expect(store.getState().undoable.map((each) => each.editLabel)).toEqual(["named the client"]);
    binding.stop();
  });
});

describe("their version, chosen in the dialog", () => {
  const mountDiverged = async () => {
    const board = await mount();
    board.setLabel("mine");
    await board.expectOnDisk("mine");
    // The remote refuses the push of it, so only this browser has the commit.
    await board.binding.commit("Mine");
    await board.pushTheirs(board.toText({ ...board.design, title: "Theirs" }));
    expect(await board.binding.sync()).toBe("diverged");
    return board;
  };

  it("comes under an edit that is made meanwhile", async () => {
    const { binding, store, ...board } = await mountDiverged();

    gates.hold("reset");
    const taking = binding.takeTheirs();
    await vi.waitFor(() => expect(gates.reached).toContain("reset"));
    board.typeReplicas(7);
    reads.delayMs = 30;
    gates.release("reset");
    await taking;

    expect(store.getState().design.title).toBe("Theirs");
    expect(board.findLabel()).toBeUndefined();
    expect(board.findReplicas()).toBe(7);
    await board.expectOnDisk("replicas: 7");
    await board.expectOnDisk("title: Theirs");
    binding.stop();
  });

  it("is not taken where a newer one, which nobody compared, cannot be read", async () => {
    const { binding, store, ...board } = await mountDiverged();
    const before = await board.readDisk();
    await board.pushTheirs(slip(board.toText(board.design)));

    const refusal = { code: "version-unreadable" };
    await expect(binding.takeTheirs()).rejects.toMatchObject(refusal);
    await expect(binding.replayOntoTheirs()).rejects.toMatchObject(refusal);

    expect(await board.readDisk()).toBe(before);
    expect(board.findLabel()).toBe("mine");
    binding.stop();
  });

  it("is the newest one, where mine is made again on it", async () => {
    const { binding, store, ...board } = await mountDiverged();
    await board.pushTheirs(board.toText({ ...board.design, title: "Newer" }));

    await binding.replayOntoTheirs();

    expect(store.getState().design.title).toBe("Newer");
    expect(board.findLabel()).toBe("mine");
    await board.expectOnDisk("title: Newer");
    binding.stop();
  });
});
