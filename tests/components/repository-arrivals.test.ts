import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDesignStore } from "@/design/store";

import type * as RefsModule from "@/workspace/storage/refs";
import type * as RemoteModule from "@/workspace/storage/remote";
import type { Design } from "kzkt/design/design";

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
  fetchRemote: async () => undefined,
  isPreMigration: async () => false,
}));

/** Holds a step of git open, as a deep history or a slow disk does. */
const gates = vi.hoisted(() => {
  const open = new Map<string, () => void>();
  const waiting = new Map<string, Promise<void>>();
  return {
    hold: (name: string) => {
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
      await waiting.get(name);
    },
  };
});
vi.mock("@/workspace/storage/refs", async (importActual) => {
  const actual = await importActual<typeof RefsModule>();
  return {
    ...actual,
    readRemoteReachableOids: async (...args: Parameters<typeof actual.readRemoteReachableOids>) => {
      await gates.pass("logs");
      return await actual.readRemoteReachableOids(...args);
    },
    checkoutBranch: async (...args: Parameters<typeof actual.checkoutBranch>) => {
      await gates.pass("checkout");
      await actual.checkoutBranch(...args);
    },
  };
});

import { bindRepository } from "@/components/canvas/repository-binding";
import { toRepositoryId } from "@/workspace/repository";
import { commit } from "@/workspace/storage/history";
import { checkoutBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { readFile, writeFile } from "@/workspace/storage/working-tree";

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
  const toText = (each: Design) => toDesignText(toDesignDocument(each, workload));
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
  const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }), {
    onNotApplied,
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
    home,
  };
};

afterEach(() => {
  gates.reached.clear();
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
    const { store, binding, seen, design, toText, pushTheirs, home } = await mount();
    await pushTheirs(slip(toText(design)));
    binding.stop();

    const again = createDesignStore(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    const reopened = bindRepository(again, home, (snapshot) => seen.push({ ...snapshot }));
    await reopened.ready;

    expect(again.getState().design.title).toBe(store.getState().design.title);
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

describe("a second binding of the same board", () => {
  it("does not wait for ever for a first one that hangs", async () => {
    const { store, binding, home } = await mount();
    binding.stop();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });

    const second = bindRepository(store, home, () => undefined, { after: new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();

    await expect(second.ready).resolves.toBeUndefined();
    second.stop();
  });
});
