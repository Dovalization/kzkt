import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDesignStore } from "@/design/store";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { readHeadOid } from "@/workspace/storage/history";
import { listBranches, readCurrentBranch } from "@/workspace/storage/refs";
import { RepositorySilentError } from "@/workspace/storage/silence-limit";

import type { DesignStore } from "@/design/store";
import type * as RemoteModule from "@/workspace/storage/remote";
import type * as WorkingTreeModule from "@/workspace/storage/working-tree";

const pushBranch = vi.fn();
const isPreMigration = vi.fn<(...args: unknown[]) => Promise<boolean>>();
const fetchRemote = vi.fn<() => Promise<void>>(async () => undefined);

/**
 * `remote.ts` is the only module in this context that touches the wire, which
 * is what makes a single stub enough. The clone builds the fixture the way a
 * real one would leave it — a history, a tree, and
 * `refs/remotes/origin/<branch>` at the commit both sides have — and the fetch
 * moves that ref, which is the whole of what "the remote moved" means now.
 */
const cloneSeed = { text: "" };

/*
 * **`importActual` and override only the wire.** `remote.ts` holds the origin's
 * identity as well as the operations that reach it, and `writeOrigin` /
 * `readOrigin` are ordinary config reads that these tests want to really run. A
 * factory listing exports by hand would silently return `undefined` for the
 * ones it forgot, which is a throw at the call site rather than a failed
 * assertion.
 */
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  cloneRepository: async (workspaceId: string, id: string, _origin: unknown, branch: string) => {
    const { writeRef } = await import("isomorphic-git");
    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    const { commit } = await import("@/workspace/storage/history");
    const { initRepository, writeFile } = await import("@/workspace/storage/working-tree");

    await initRepository(workspaceId, id);
    await writeFile(workspaceId, id, "checkout.design.yaml", cloneSeed.text);
    const oid = await commit(workspaceId, id, "Add checkout", {
      name: "Ada",
      email: "ada@example.com",
    });
    await writeRef({
      fs: getWorkspaceFilesystem(workspaceId),
      dir: `/${id}`,
      ref: `refs/remotes/origin/${branch}`,
      value: oid ?? "",
      force: true,
    });
  },
  fetchRemote: () => fetchRemote(),
  pushBranch: (...args: unknown[]) => pushBranch(...args),
  isPreMigration: (...args: unknown[]) => isPreMigration(...args),
  deleteRemoteBranch: async () => undefined,
}));

/*
 * A read of the design file waits here while `held.gate` is set, and says it is waiting. That is
 * the gap between a binding opening and its first read landing, held open for as long as a test
 * needs it.
 */
const held = vi.hoisted(() => ({
  gate: undefined as Promise<void> | undefined,
  reached: () => {},
}));
vi.mock("@/workspace/storage/working-tree", async (importActual) => {
  const actual = await importActual<typeof WorkingTreeModule>();
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      const [, , path] = args;
      if (path === "checkout.design.yaml" && held.gate !== undefined) {
        held.reached();
        await held.gate;
      }
      return await actual.readFile(...args);
    },
  };
});

import { createBranchCounter } from "@/components/canvas/branch-counts";
import { bindRepository } from "@/components/canvas/repository-binding";
import { createUnwrittenEdits } from "@/components/canvas/unwritten-edits";
import { toRepositoryId } from "@/workspace/repository";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { readFile } from "@/workspace/storage/working-tree";

import type { LocalRepositorySnapshot } from "@/components/canvas/repository-binding";

/**
 * What binds a design to its repository, and what it reports while doing it.
 *
 * **A `dom` test rather than a `node` one because of the mock, not the DOM.**
 * `repository-binding.ts` imports a `"use server"` module that reaches Prisma
 * at import time; the binding renders nothing. What is under test is the
 * snapshot stream, so the assertions are on what `report` was called with.
 *
 * **There are no fake timers here, and that is the point.** The predecessor
 * needed them — a thirty-second debounce, then two more flushes for the write's
 * own promise chain — because saving meant committing on a schedule. With a
 * working tree there is no schedule: a write happens because an edit happened,
 * and a commit happens because somebody asked.
 */

const ADDRESS = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };

const HOME = {
  repositoryId: toRepositoryId(ADDRESS),
  workspaceId: "test-user",
  designPath: "checkout.design.yaml",
  author: { name: "Ada", email: "ada@example.com" },
  remote: {
    ...ADDRESS,
    branch: "main",
    defaultBranch: "main",
    headSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    text: "",
  },
};

/** The branch the last push was told to send. */
const pushedBranch = () => pushBranch.mock.calls.at(-1)?.[2] as string | undefined;

/** The commit a branch points at. */
const tipOf = async (workspaceId: string, id: string, branch: string): Promise<string> => {
  const { resolveRef } = await import("isomorphic-git");
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  return await resolveRef({ fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}`, ref: branch });
};

/**
 * A push that lands, which means the tracking ref moves.
 *
 * **The stub has to do this or it is not modelling a push.** `git.push` updates
 * `refs/remotes/origin/<branch>` on success, and every "is this pushed" question
 * in the app is now answered from that ref — so a stub that only records the
 * call would leave the working copy believing its work never travelled.
 */
const landsPush = async (workspaceId: string, id: string, branch: string) => {
  const { resolveRef, writeRef } = await import("isomorphic-git");
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  const at = { fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}` };

  const tip = await resolveRef({ ...at, ref: branch });
  await writeRef({ ...at, ref: `refs/remotes/origin/${branch}`, value: tip, force: true });
};

/**
 * Move the remote to a commit this copy does not have.
 *
 * Written with plumbing rather than by committing, because committing would put
 * it in the local branch's history — which is the one thing it must not be in.
 * This is what a fetch brings back when somebody else has pushed.
 */
const remoteMovesTo = async (
  workspaceId: string,
  id: string,
  designPath: string,
  text: string,
): Promise<string> => {
  const { resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
    await import("isomorphic-git");
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  const at = { fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}` };

  const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
  const blob = await writeBlob({ ...at, blob: new TextEncoder().encode(text) });
  const tree = await writeTree({
    ...at,
    tree: [{ mode: "100644", path: designPath, oid: blob, type: "blob" }],
  });
  const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
  const oid = await writeCommit({
    ...at,
    commit: { tree, parent: [parent], author: who, committer: who, message: "their work" },
  });

  await writeRef({ ...at, ref: "refs/remotes/origin/main", value: oid, force: true });
  return oid;
};

/**
 * A design, and the file a repository would hold for it.
 *
 * **Derived rather than written by hand**, and that is load-bearing: the clone
 * lands this text and then the first write serialises the store, so a hand-typed
 * literal would open the design already modified — a diff nobody made, against a
 * file nobody touched. Deriving it is also what proves the byte-identical claim
 * rather than asserting it.
 */
const bound = async () => {
  const design = buildSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id ?? "";
  const workload = buildDefaultWorkload(nodeId);
  const store = createDesignStore(design, workload);
  const seen: LocalRepositorySnapshot[] = [];

  const text = toDesignText(toDesignDocument(design, workload));
  cloneSeed.text = text;

  const home = {
    ...HOME,
    // A fresh workspace per test, so IndexedDB state cannot leak between them.
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    remote: { ...HOME.remote, text },
  };

  const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }), {
    unwritten: createUnwrittenEdits(store),
  });
  await binding.ready;

  return { store, seen, binding, nodeId, home };
};

describe("binding a design to its repository", () => {
  beforeEach(() => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    isPreMigration.mockReset();
    isPreMigration.mockResolvedValue(false);
  });

  it("writes the working tree without committing anything", async () => {
    const { store, seen, nodeId } = await bound();

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    // The whole phase, in one assertion: an edit reached the disk and no commit
    // was made, and nothing was scheduled to make one.
    expect(pushBranch).not.toHaveBeenCalled();
    expect(seen.at(-1)?.changes).toEqual([{ path: HOME.designPath, kind: "modified" }]);
  });

  it("reports saved once a commit has been pushed", async () => {
    const { store, seen, binding, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 3 }, "scaled it to 3");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("scale the app tier");

    // The predecessor's shipped bug was the mirror of this: a commit that
    // LANDED reported as dirty, because the snapshot was computed one step
    // before the fact it described.
    expect(pushBranch).toHaveBeenCalledOnce();
    expect(seen.at(-1)?.state).toBe("saved");
    expect(seen.at(-1)?.changes).toEqual([]);
  });

  it("says the work is only in this browser when the push fails", async () => {
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 4 }, "scaled it to 4");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("scale the app tier");

    // The commit is real and local; only the push failed. `unreachable` beats
    // `unpushed` because the reason it has not travelled is the failure — and a
    // thrown push that is not a `PushRejectedError` is exactly that.
    expect(seen.at(-1)?.state).toBe("unreachable");
    expect(seen.at(-1)?.failure).toMatchObject({ step: "push", error: { response: "network" } });
  });

  it("blames a silent repository, not this browser's storage, for what failed on open", async () => {
    // The first thing a binding asks, standing in for any request that goes unanswered there.
    isPreMigration.mockRejectedValue(new RepositorySilentError());

    const { seen } = await bound();

    await vi.waitFor(() =>
      expect(seen.at(-1)?.failure).toMatchObject({
        step: "sync",
        error: { code: "repository-silent" },
      }),
    );
  });

  it("says not connected, with no raw error, when the git proxy finds no live connection", async () => {
    // What isomorphic-git throws for the proxy's 404, whose body is the refusal's name.
    pushBranch.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error("HTTP Error: 404 Not Found"), {
          code: "HttpError",
          data: { statusCode: 404, statusMessage: "Not Found", response: "not-connected" },
        }),
      ),
    );

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 4 }, "scaled it to 4");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("scale the app tier");

    expect(seen.at(-1)?.state).toBe("not-connected");
    expect(seen.at(-1)?.failure).toBeUndefined();
  });

  /**
   * A35: the draft came from the command log, which nothing on the git path
   * advanced, so a commit on a branch listed its parent's changes again, and
   * eight clicks were eight lines. A diff against HEAD reads right after a
   * reload, after a commit, and across a run of clicks.
   */
  it("drafts the message from the diff against HEAD, not from the log", async () => {
    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 3 }, "scaled to 3");
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 4 }, "scaled to 4");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    expect(binding.draftMessage().subject).toMatch(/ ×\d+ → ×4$/);

    // A reload, without one: `load` empties the log, and the draft is the same.
    const { design, workload } = store.getState();
    store.getState().load(design, workload);
    expect(binding.draftMessage().subject).toMatch(/ ×\d+ → ×4$/);

    await binding.commit("scale the app tier");
    expect(binding.draftMessage()).toEqual({ subject: "Update design", body: "" });

    // On a branch, only the work since the branch's own HEAD.
    await binding.startBranch("sale-prep");
    store.getState().setWorkload({ ...workload, rps: workload.rps * 2 });
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    expect(binding.draftMessage()).toEqual({ subject: "Changed the traffic", body: "" });
  });

  it("says that a branch could not be made, and stays on the branch it was on", async () => {
    const { binding, home } = await bound();

    await expect(binding.startBranch("main")).rejects.toThrow("already exists");

    expect(await readCurrentBranch(home.workspaceId, home.repositoryId)).toBe("main");
  });

  it("makes no push when there is nothing to commit", async () => {
    const { binding } = await bound();

    await binding.commit("nothing changed");

    // An empty commit is not a thing a person meant to make, and pushing one
    // would spend a request saying so.
    expect(pushBranch).not.toHaveBeenCalled();
  });

  it("carries the message somebody wrote, rather than drafting one", async () => {
    const { store, binding, seen, nodeId, home } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "scaled it to 5");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("raise checkout capacity");

    /*
     * `wip: 2 changes` was the fallback when commits happened on a timer and
     * nobody was there to name them. Nothing generates a message any more.
     *
     * Read off the repository rather than off what a push was handed, which is
     * the shape of every assertion this file lost: a packfile carries the
     * commit, so the commit IS the evidence.
     */
    const { readLog } = await import("@/workspace/storage/history");
    const log = await readLog(home.workspaceId, home.repositoryId);
    expect(log.at(0)?.message).toBe("raise checkout capacity");
  });
});

/**
 * The four defects Phase 32 left behind, each asserted where it lived.
 *
 * Written against the SYMPTOM rather than the mechanism — the branch a push
 * targets, the number of times it can be attempted, the messages that arrive —
 * because every one of these passed a green suite while being wrong.
 */
describe("pushing", () => {
  beforeEach(() => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    isPreMigration.mockReset();
    isPreMigration.mockResolvedValue(false);
  });

  it("goes to the branch HEAD is on, never the one the design was opened at", async () => {
    const { store, binding, seen, nodeId } = await bound();
    await binding.startBranch("sale-prep");
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 6 }, "scaled it to 6");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("raise capacity for the sale");

    /*
     * Defect 1, and the reason it is asserted directly: this used to succeed
     * against `main` with no error at all, because the parent sha had not
     * moved. Work somebody deliberately kept off the default branch landed on
     * it. A test that only checked the happy path would pass over that.
     */
    expect(pushedBranch()).toBe("sale-prep");
    expect(seen.at(-1)?.branch).toBe("sale-prep");
  });

  it("can be retried after a failure, without inventing an edit", async () => {
    pushBranch.mockImplementationOnce(() => Promise.reject(new Error("network")));

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");
    expect(seen.at(-1)?.state).toBe("unreachable");

    await binding.push();

    // Defect 2: `commit` was the only caller of the write path and returns
    // early when there is nothing to commit, so the one state the risk section
    // is about had no action attached to it.
    expect(seen.at(-1)?.state).toBe("saved");
  });
});

describe("reopening a design that has uncommitted work", () => {
  beforeEach(() => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    isPreMigration.mockReset();
    isPreMigration.mockResolvedValue(false);
  });

  it("keeps the working tree rather than writing the remote's copy over it", async () => {
    // A RELOAD, as far as anything here can model one: the working copy
    // survives, and a second binding arrives with a store seeded from the
    // server — which is what the provider does on mount, because the scene
    // comes from the remote.
    const first = await bound();
    const { store, nodeId, home } = first;
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 9 }, "scaled it to 9");
    await vi.waitFor(() => expect(first.seen.at(-1)?.state).toBe("uncommitted"));
    first.binding.stop();

    const reopened = createDesignStore(
      buildSeedDesign(() => crypto.randomUUID()),
      buildDefaultWorkload(nodeId),
    );
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(reopened, home, (snapshot) => seen.push({ ...snapshot }), {
      unwritten: createUnwrittenEdits(reopened),
    });
    await binding.ready;

    // The edit is still there and still uncommitted. Writing the store over the
    // tree here is what silently destroyed uncommitted work, and reported
    // "Pushed" over it afterwards.
    expect(await readFile(home.workspaceId, home.repositoryId, home.designPath)).toContain(
      "replicas: 9",
    );
    expect(seen.at(-1)?.state).toBe("uncommitted");
    binding.stop();
  });

  /*
   * The working tree holds replicas 9 and the title "On disk", uncommitted. A second binding opens
   * a store seeded from the remote, holds its first read of the file, and makes `edit` in that gap.
   */
  const reopenWithAnEditInTheGap = async (edit: (store: DesignStore) => void) => {
    const first = await bound();
    const { store, nodeId, home } = first;
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 9 }, "scaled it to 9");
    store.getState().dispatch({ op: "setTitle", title: "On disk" }, "renamed design");
    await first.binding.drain();

    const reopened = createDesignStore(store.getState().base, buildDefaultWorkload(nodeId));
    const release = { open: () => {} };
    const reached = new Promise<void>((resolve) => {
      held.reached = resolve;
    });
    held.gate = new Promise<void>((resolve) => {
      release.open = resolve;
    });

    const binding = bindRepository(reopened, home, () => {}, {
      unwritten: createUnwrittenEdits(reopened),
    });
    await reached;
    edit(reopened);
    held.gate = undefined;
    release.open();
    await binding.ready;
    await binding.drain();

    const onDisk = await readFile(home.workspaceId, home.repositoryId, home.designPath);
    return { design: reopened.getState().design, onDisk };
  };

  it("keeps an edit made before the first read lands, on top of the working tree", async () => {
    const { design, onDisk } = await reopenWithAnEditInTheGap((store) => {
      store.getState().dispatch({ op: "setTitle", title: "Payments path" }, "renamed design");
    });

    expect(design.title).toBe("Payments path");
    expect(design.nodes[0]?.replicas).toBe(9);
    expect(onDisk).toContain("replicas: 9");
    expect(onDisk).toContain("Payments path");
  });

  it("opens the working tree as it is when the edit in the gap was undone", async () => {
    const { design, onDisk } = await reopenWithAnEditInTheGap((store) => {
      store.getState().dispatch({ op: "setTitle", title: "Payments path" }, "renamed design");
      store.getState().undo();
    });

    expect(design.title).toBe("On disk");
    expect(design.nodes[0]?.replicas).toBe(9);
    expect(onDisk).toContain("On disk");
  });

  it("keeps the edit when it was undone and redone in the gap", async () => {
    const { design, onDisk } = await reopenWithAnEditInTheGap((store) => {
      store.getState().dispatch({ op: "setTitle", title: "Payments path" }, "renamed design");
      store.getState().undo();
      store.getState().redo();
    });

    expect(design.title).toBe("Payments path");
    expect(onDisk).toContain("Payments path");
  });
});

/**
 * Taking the remote's newer state, in git's terms rather than the store's.
 *
 * The recovery this replaces did the same job for the DOCUMENT and left the
 * repository out of it — the tracking refs still pointed where the old remote
 * had been, and the local commits were still counted as unpushed. So these
 * assert on what the working tree and the refs say, not only on what the board
 * shows: the store learning was never the half that was missing.
 */
describe("when the remote has moved", () => {
  beforeEach(() => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    isPreMigration.mockReset();
    isPreMigration.mockResolvedValue(false);
  });

  /** The same design under a different title, as the remote would hold it. */
  const theirs = (store: ReturnType<typeof createDesignStore>): string => {
    const { design, workload } = store.getState();
    return toDesignText(toDesignDocument({ ...design, title: "Theirs" }, workload));
  };

  /**
   * Somebody else pushed, and this copy hears about it.
   *
   * Two steps because they are two facts now: the remote holds a commit this
   * copy does not, and the page's render carries the sha that says so. `pull`
   * takes the sha alone — the bytes it used to take are in the objects.
   */
  const remoteMoved = async (
    binding: { pull: (sha: string) => Promise<void> },
    home: { workspaceId: string; repositoryId: string; designPath: string },
    text: string,
  ): Promise<string> => {
    const sha = await remoteMovesTo(home.workspaceId, home.repositoryId, home.designPath, text);
    await binding.pull(sha);
    return sha;
  };

  it("takes the remote's version when there is nothing here to lose", async () => {
    const { store, binding, home } = await bound();

    await remoteMoved(binding, home, theirs(store));

    expect(store.getState().design.title).toBe("Theirs");
    expect(await readFile(home.workspaceId, home.repositoryId, home.designPath)).toContain(
      "Theirs",
    );
  });

  /**
   * A65: a move is not work the remote's version would lose. Layout is a
   * sidecar, so the copy takes theirs and keeps the move, with no dialog.
   */
  it("takes theirs and keeps a move, when a move is the only uncommitted work", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "move", nodeId, to: { x: 30, y: 40 } }, "moved it");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await remoteMoved(binding, home, remote);

    expect(seen.at(-1)?.diverged).toBeUndefined();
    expect(store.getState().design.title).toBe("Theirs");
    expect(store.getState().design.layout?.[nodeId]).toEqual({ x: 30, y: 40 });
    // The move is still uncommitted work, on top of the remote's version.
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    expect(await readFile(home.workspaceId, home.repositoryId, home.designPath)).toContain(
      "Theirs",
    );
  });

  it("answers diverged on every check while the branch has moved under work", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await remoteMovesTo(home.workspaceId, home.repositoryId, home.designPath, remote);

    // The second check used to answer "current", because the failure text had
    // not changed, while the dialog reopened over it.
    expect(await binding.sync()).toBe("diverged");
    expect(await binding.sync()).toBe("diverged");
  });

  it("says that the repository cannot be reached where the choice was, and offers it again", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await remoteMovesTo(home.workspaceId, home.repositoryId, home.designPath, remote);
    await binding.sync();
    expect(seen.at(-1)?.state).toBe("behind");

    const badGateway = Object.assign(new Error("HTTP Error: 502"), {
      code: "HttpError",
      data: { statusCode: 502, response: "", isFromGitProvider: true },
    });
    fetchRemote.mockRejectedValueOnce(badGateway);
    await expect(binding.sync()).rejects.toBe(badGateway);
    expect(seen.at(-1)).toMatchObject({
      state: "unreachable",
      failure: { step: "sync", error: { status: 502, reason: "GitHub is not available." } },
    });

    expect(await binding.sync()).toBe("diverged");
    expect(seen.at(-1)?.state).toBe("behind");
  });

  it("leaves the tree alone when there are uncommitted edits, and says why", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    const sha = await remoteMoved(binding, home, remote);

    // A design is one file, so both sides changed the same thing. Overwriting
    // is the one answer that loses work silently.
    expect(store.getState().design.title).not.toBe("Theirs");
    expect(seen.at(-1)?.state).toBe("behind");
    expect(seen.at(-1)?.failure?.error.code).toBe("versions-differ");

    /*
     * **The bytes travel with the refusal**, which is what turns this from a
     * dead end into a comparison — and is the whole of Phase 39's Step 0. It
     * used to end at the sentence, which a panel can print and nothing can act
     * on. The sentence lost "Start a branch to keep it" at the same time:
     * branching is one of three answers now rather than the only offer.
     */
    expect(seen.at(-1)?.diverged?.sha).toBe(sha);
    expect(seen.at(-1)?.diverged?.text).toBe(remote);

    /*
     * **And the commit both lines came from**, which Phase 39 proved could not
     * exist: the working copy's history was snapshots and a push minted new
     * shas, so nothing was shared. The clone's own commit is the ancestor of
     * both sides here, and its bytes are what the design said before either of
     * them touched it. Phase 39
     */
    expect(seen.at(-1)?.diverged?.base?.sha).toBe(
      await readHeadOid(home.workspaceId, home.repositoryId),
    );
    expect(seen.at(-1)?.diverged?.base?.text).toBe(home.remote.text);
  });

  /**
   * The headline of the reopening, as the case that used to have no answer.
   *
   * `rebase` replays the store's PENDING history, so a reload left the third
   * answer offering nothing — and arriving at a conflict almost always means a
   * reload. A changeset derived from the merge base is what this copy DID
   * rather than what it still remembers doing. Phase 39
   */
  it("replays committed work onto theirs after the command log is gone", async () => {
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));

    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");

    /*
     * A reload, without one. `load` is what the binding itself calls when it
     * adopts the tree, and it empties the log — so this is the same state a
     * fresh tab would open in, reached without rebuilding one.
     */
    const { design, workload } = store.getState();
    store.getState().load(design, workload);

    await remoteMoved(binding, home, remote);

    expect(binding.hasReplayable()).toBe(true);

    const mine = await readHeadOid(home.workspaceId, home.repositoryId);
    const outcome = await binding.replayOntoTheirs();

    expect(outcome?.dropped).toEqual([]);
    expect(outcome?.replayed).toHaveLength(1);

    // Both survive, which is the whole claim: their rename and my replica
    // count are different elements, so replaying keeps each.
    expect(store.getState().design.title).toBe("Theirs");
    expect(store.getState().design.nodes.find((node) => node.id === nodeId)?.replicas).toBe(8);
    // And the commit the replay reset away is still a commit, on its backup.
    expect(outcome?.kept).toBe(`main-mine-${mine?.slice(0, 7) ?? ""}`);
  });

  /**
   * The traffic, the cards and the paths are in the file and not in the design's diff, so a replay
   * took theirs and said that it kept both.
   */
  describe("what a replay carries beside the design", () => {
    type Documents = Pick<
      ReturnType<ReturnType<typeof createDesignStore>["getState"]>,
      "design" | "workload"
    >;
    const toText = ({ design, workload }: Documents) =>
      toDesignText(toDesignDocument(design, workload));

    /** Both sides start from one commit, mine is committed, and the command log is gone. */
    const divergeWith = async (
      changeMine: (start: Documents) => Documents,
      changeTheirs: (start: Documents) => Documents,
    ) => {
      pushBranch.mockImplementation(() => Promise.reject(new Error("network")));
      const { store, binding, seen, home, nodeId } = await bound();
      const { design, workload } = store.getState();
      const mine = changeMine({ design, workload });
      const theirText = toText(changeTheirs({ design, workload }));

      store.getState().load(mine.design, mine.workload);
      await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
      await binding.commit("my work");
      await remoteMoved(binding, home, theirText);
      return { store, binding, nodeId };
    };
    const withRps =
      (rps: number) =>
      ({ design, workload }: Documents): Documents => ({ design, workload: { ...workload, rps } });
    const withTitle =
      (title: string) =>
      ({ design, workload }: Documents): Documents => ({ design: { ...design, title }, workload });
    const withCardAt =
      (x: number) =>
      ({ design, workload }: Documents): Documents => ({
        design: { ...design, layout: { [design.nodes[0]?.id ?? ""]: { x, y: 0 } } },
        workload,
      });

    it("offers a replay for a change of traffic alone, and keeps it where theirs did not move", async () => {
      const { store, binding } = await divergeWith(withRps(7000), withTitle("Theirs"));

      expect(binding.hasReplayable()).toBe(true);
      expect(await binding.replayOntoTheirs()).toMatchObject({
        replayed: ["changed the traffic"],
        dropped: [],
      });
      expect(store.getState().workload.rps).toBe(7000);
      expect(store.getState().design.title).toBe("Theirs");
    });

    it("keeps their traffic where mine did not move", async () => {
      const { store, binding } = await divergeWith(withTitle("Mine"), withRps(9000));
      const outcome = await binding.replayOntoTheirs();

      expect(outcome?.dropped).toEqual([]);
      expect(outcome?.replayed).not.toContain("changed the traffic");
      expect(store.getState().workload.rps).toBe(9000);
      expect(store.getState().design.title).toBe("Mine");
    });

    it("names my traffic as not applied where both moved it, and still carries the rest", async () => {
      const { store, binding } = await divergeWith(
        (start) => withTitle("Mine")(withRps(7000)(start)),
        withRps(9000),
      );
      const outcome = await binding.replayOntoTheirs();

      expect(outcome?.dropped).toEqual(["changed the traffic"]);
      expect(store.getState().workload.rps).toBe(9000);
      expect(store.getState().design.title).toBe("Mine");
    });

    it("offers no replay where all of my work is a traffic that theirs moved too", async () => {
      const { binding } = await divergeWith(withRps(7000), withRps(9000));

      expect(binding.hasReplayable()).toBe(false);
    });

    it("carries a card that only mine moved", async () => {
      const carried = await divergeWith(withCardAt(480), withTitle("Theirs"));
      expect(await carried.binding.replayOntoTheirs()).toMatchObject({
        replayed: ["moved nodes"],
        dropped: [],
      });
      expect(carried.store.getState().design.layout?.[carried.nodeId]).toEqual({ x: 480, y: 0 });
    });

    it("names a card that both moved, and leaves it where theirs put it", async () => {
      const { store, binding, nodeId } = await divergeWith(withCardAt(480), withCardAt(960));

      expect((await binding.replayOntoTheirs())?.dropped).toEqual(["moved nodes"]);
      expect(store.getState().design.layout?.[nodeId]).toEqual({ x: 960, y: 0 });
    });
  });

  /**
   * A65: the one enabled answer over uncommitted work pushed a branch nobody
   * asked for. Keeping mine now makes the branch and stops there; the git
   * button offers the push.
   */
  it("keeps mine on a branch of its own, and pushes nothing", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await remoteMoved(binding, home, remote);
    const pushesBefore = pushBranch.mock.calls.length;

    const name = await binding.keepMine();

    expect(name).toBe("main-local");
    expect(await readCurrentBranch(home.workspaceId, home.repositoryId)).toBe("main-local");
    // The uncommitted work came along, and nothing went anywhere.
    expect(store.getState().design.nodes.find((node) => node.id === nodeId)?.replicas).toBe(8);
    expect(seen.at(-1)?.state).toBe("uncommitted");
    expect(seen.at(-1)?.diverged).toBeUndefined();
    expect(pushBranch.mock.calls.length).toBe(pushesBefore);
  });

  /**
   * A67: "Take theirs" is a hard reset, and a hard reset drops the commits the
   * branch had. The commit that only this browser has goes to a branch of its
   * own first, and the answer names it, so the dialog can offer to push it.
   */
  it("keeps the commit only this browser had on a backup branch when taking theirs", async () => {
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));

    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");
    const mine = await readHeadOid(home.workspaceId, home.repositoryId);

    const sha = await remoteMoved(binding, home, remote);
    const taken = await binding.takeTheirs();

    const backup = `main-mine-${mine?.slice(0, 7) ?? ""}`;
    expect(taken.kept).toBe(backup);
    expect(store.getState().design.title).toBe("Theirs");
    expect(await readHeadOid(home.workspaceId, home.repositoryId)).toBe(sha);
    expect(await listBranches(home.workspaceId, home.repositoryId)).toContain(backup);
    expect(await tipOf(home.workspaceId, home.repositoryId, backup)).toBe(mine);

    // The backup is local until asked, and asking pushes that branch, not HEAD's.
    expect(pushedBranch()).toBe("main");
    pushBranch.mockImplementation(landsPush);
    await binding.sendBranch(backup);
    expect(pushedBranch()).toBe(backup);

    // A push that fails is told to the caller, who keeps the offer on screen.
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));
    await expect(binding.sendBranch(backup)).rejects.toThrow("network");
  });

  it("has nothing that is only here, when another page fetched what is newer", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    await remoteMovesTo(home.workspaceId, home.repositoryId, home.designPath, theirs(store));

    // An edit and its undo, so the board looks at the repository again.
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    store.getState().undo();
    await vi.waitFor(() => expect(seen.at(-1)?.state).not.toBe("uncommitted"));

    expect(seen.at(-1)).toMatchObject({ state: "saved", commitsAhead: 0, incoming: 1 });
    binding.stop();
  });

  it("does not say that a commit was sent, where the history cannot be read", async () => {
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));
    const { store, binding, seen, home, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");
    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    const oid = (await readHeadOid(home.workspaceId, home.repositoryId)) ?? "";
    const object = `${oid.slice(0, 2)}/${oid.slice(2)}`;
    await getWorkspaceFilesystem(home.workspaceId).promises.unlink(
      `/${home.repositoryId}/.git/objects/${object}`,
    );

    const counts = await createBranchCounter(home.workspaceId, home.repositoryId).count(
      "main",
      oid,
      await tipOf(home.workspaceId, home.repositoryId, "refs/remotes/origin/main"),
    );

    expect(counts.aheadCount).toBe(1);
    binding.stop();
  });

  it("says that a new branch is only here, before it has a commit of its own", async () => {
    const { binding, seen } = await bound();

    await binding.startBranch("plan");

    expect(seen.at(-1)).toMatchObject({ state: "ahead", branch: "plan", commitsAhead: 0 });
    binding.stop();
  });

  it("leaves the tree alone when a commit has not been pushed", async () => {
    pushBranch.mockImplementation(() => Promise.reject(new Error("network")));

    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");

    await remoteMoved(binding, home, remote);

    expect(store.getState().design.title).not.toBe("Theirs");
    expect(seen.at(-1)?.state).toBe("behind");
  });

  it("does nothing while HEAD is on a branch the page is not about", async () => {
    const { store, binding, home } = await bound();
    await binding.startBranch("sale-prep");

    await remoteMoved(binding, home, theirs(store));

    // A refresh resolves the DEFAULT branch. Rewriting these files to say what
    // it holds would be the checkout nobody asked for.
    expect(store.getState().design.title).not.toBe("Theirs");
  });

  it("goes to the branch the address names, and leaves the local branch intact", async () => {
    const first = await bound();
    const remote = theirs(first.store);
    await first.binding.startBranch("sale-prep");
    await first.binding.commit("work in progress");
    first.binding.stop();

    /*
     * **The address wins, and the local branch survives it.**
     *
     * This fixed the opposite until the branch became part of a design's
     * address: a copy left on a local branch stayed there and `reconcile`
     * silently did nothing, so the URL named one branch and the canvas drew
     * another. `arriveAt` settles the branch first now.
     *
     * The property the original test was written for is unchanged and is the
     * one that matters — the default branch's files are never written onto
     * somebody's local branch. It is answered by checking out FIRST rather than
     * by declining to act: `sale-prep` still exists, still holds its commit,
     * and has none of the remote's bytes on it.
     *
     * A dirty tree is the case that still refuses — see `ensureOnBranch`.
     */
    const reopened = createDesignStore(
      buildSeedDesign(() => crypto.randomUUID()),
      buildDefaultWorkload(first.nodeId),
    );
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(
      reopened,
      {
        ...first.home,
        remote: {
          ...first.home.remote,
          headSha: "ccccccccccccccccccccccccccccccccccccccc1",
          text: remote,
        },
      },
      (snapshot) => seen.push({ ...snapshot }),
      { unwritten: createUnwrittenEdits(reopened) },
    );
    await binding.ready;

    expect(seen.at(-1)?.branch).toBe("main");
    expect(await listBranches(first.home.workspaceId, first.home.repositoryId)).toContain(
      "sale-prep",
    );

    // The local branch kept its own work and took none of the remote's.
    await binding.switchTo("sale-prep");
    expect(
      await readFile(first.home.workspaceId, first.home.repositoryId, first.home.designPath),
    ).not.toContain("Theirs");
    binding.stop();
  });

  it("takes it on reopen, without asking the provider for anything", async () => {
    const first = await bound();
    const remote = theirs(first.store);
    first.binding.stop();

    /*
     * A reload, with the remote having moved while nobody was looking.
     *
     * **This claim got stronger rather than weaker.** It used to mean "the page
     * carried the bytes, so no second request was needed" — the bytes came from
     * the provider either way, just on the render rather than on a call. The
     * commit is in the object store now, so reopening reads a local disk and
     * asks nothing of anybody.
     */
    const sha = await remoteMovesTo(
      first.home.workspaceId,
      first.home.repositoryId,
      first.home.designPath,
      remote,
    );

    const reopened = createDesignStore(
      buildSeedDesign(() => crypto.randomUUID()),
      buildDefaultWorkload(first.nodeId),
    );
    const binding = bindRepository(
      reopened,
      { ...first.home, remote: { ...first.home.remote, headSha: sha, text: remote } },
      () => undefined,
      { unwritten: createUnwrittenEdits(reopened) },
    );
    await binding.ready;

    expect(reopened.getState().design.title).toBe("Theirs");
    binding.stop();
  });

  describe("an answer to a conflict that cannot be given", () => {
    const inConflict = async () => {
      pushBranch.mockImplementation(() => Promise.reject(new Error("network")));
      const mounted = await bound();
      const { store, binding, seen, home, nodeId } = mounted;
      const remote = theirs(store);
      store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
      await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
      await binding.commit("scale the app tier");
      await remoteMoved(binding, home, remote);
      return { ...mounted, disk: getWorkspaceFilesystem(home.workspaceId).promises };
    };

    it.each(["takeTheirs", "keepMine", "replayOntoTheirs"] as const)(
      "%s throws where the disk refuses it, and the choice stays",
      async (answer) => {
        const { binding, seen, disk } = await inConflict();
        const refusal = vi
          .spyOn(disk, "writeFile")
          .mockRejectedValue(new Error("The disk is full."));

        await expect(binding[answer]()).rejects.toThrow("The disk is full.");
        refusal.mockRestore();

        expect(seen.at(-1)?.diverged).toBeDefined();
        binding.stop();
      },
    );

    it("refuses the version of the repository over changes that are not committed", async () => {
      const { store, binding, seen, nodeId } = await inConflict();
      store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 9 }, "scaled it to 9");
      await vi.waitFor(() => expect(seen.at(-1)?.changes).not.toHaveLength(0));

      await expect(binding.takeTheirs()).rejects.toMatchObject({ code: "uncommitted-changes" });
      binding.stop();
    });
  });
});

describe("sending another branch", () => {
  it("keeps the change that an edit made while everything was read again", async () => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    const { store, binding, seen, nodeId } = await bound();
    await binding.startBranch("plan");
    await binding.switchTo("main");

    const reading = { goOn: () => {} };
    const isReached = new Promise<void>((resolve) => {
      held.reached = resolve;
    });
    held.gate = new Promise((resolve) => {
      reading.goOn = resolve;
    });
    const sent = binding.sendBranch("plan");
    await isReached;
    held.gate = undefined;
    await new Promise((resolve) => setTimeout(resolve, 50));
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await new Promise((resolve) => setTimeout(resolve, 100));
    reading.goOn();
    await sent;
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen.at(-1)?.state).toBe("uncommitted");
    binding.stop();
  });
});

describe("a branch that cannot be deleted", () => {
  it("refuses the branch that the board is on, and names it", async () => {
    const { binding } = await bound();

    await expect(binding.dropBranch("main")).rejects.toMatchObject({
      code: "branch-in-use",
      facts: { branch: "main" },
    });
    binding.stop();
  });
});

describe("a switch of branch that fails", () => {
  it("is told to the caller, and is no failure to write", async () => {
    const { binding, seen } = await bound();

    await expect(binding.switchTo("not-a-branch")).rejects.toThrow();

    expect(seen.at(-1)?.failure).toBeUndefined();
    binding.stop();
  });
});

describe("a step of git while another tab is in the middle of one", () => {
  type Bound = Awaited<ReturnType<typeof bound>>;
  const steps: { name: string; run: (binding: Bound["binding"]) => Promise<unknown> }[] = [
    { name: "a commit", run: (binding) => binding.commit("Rename the client") },
    { name: "a switch", run: (binding) => binding.switchTo("plan") },
    { name: "a new branch", run: (binding) => binding.startBranch("another") },
    { name: "a deleted branch", run: (binding) => binding.dropBranch("plan") },
    { name: "a sync", run: (binding) => binding.sync() },
    { name: "mine, kept on a branch", run: (binding) => binding.keepMine() },
  ];

  it.each(steps)("waits for it: $name", async ({ run }) => {
    const { store, binding, seen, home, nodeId } = await bound();
    await binding.startBranch("plan");
    await binding.switchTo("main");
    store.getState().dispatch({ op: "setNodeLabel", nodeId, label: "Named" }, "named");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    const readState = async () => ({
      head: await readHeadOid(home.workspaceId, home.repositoryId),
      branch: await readCurrentBranch(home.workspaceId, home.repositoryId),
      branches: await listBranches(home.workspaceId, home.repositoryId),
    });
    const before = await readState();

    const otherTab = { finish: () => {} };
    const theirStep = runInRepositoryTurn(
      home.workspaceId,
      home.repositoryId,
      () =>
        new Promise<void>((resolve) => {
          otherTab.finish = resolve;
        }),
    );
    const mine = { isDone: false };
    // A switch over the edit is refused, and that too only after the other step.
    const step = run(binding)
      .catch(() => undefined)
      .finally(() => {
        mine.isDone = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(mine.isDone).toBe(false);
    expect(await readState()).toEqual(before);

    otherTab.finish();
    await Promise.all([theirStep, step]);
    expect(mine.isDone).toBe(true);
    binding.stop();
  });
});

/**
 * Plan 4, step 2: a rename moves the file, so it needs a moment when the binding
 * has written everything it was given and writes nothing more.
 */
describe("draining a binding", () => {
  beforeEach(() => {
    pushBranch.mockReset();
    pushBranch.mockImplementation(landsPush);
    isPreMigration.mockReset();
    isPreMigration.mockResolvedValue(false);
  });

  it("writes every edit made before it, and none made after it", async () => {
    const { store, binding, seen, nodeId, home } = await bound();
    const designOnDisk = () => readFile(home.workspaceId, home.repositoryId, home.designPath);

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "scaled it to 5");
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
    await binding.drain();
    // The refresh that ends each queued write has run, with no wait here.
    expect(seen.at(-1)?.state).toBe("uncommitted");
    expect(await designOnDisk()).toContain("replicas: 7");

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await binding.drain();
    expect(await designOnDisk()).toContain("replicas: 7");
    expect(await designOnDisk()).not.toContain("replicas: 8");
  });
});

describe("the browser's prompt on leaving the page", () => {
  const isLeavingStopped = (): boolean => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("is set while an edit's write to the working copy is pending, and gone once it lands", async () => {
    const { store, nodeId, binding, home } = await bound();
    expect(isLeavingStopped()).toBe(false);

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 9 }, "scale");
    expect(isLeavingStopped()).toBe(true);

    await vi.waitFor(() => {
      expect(isLeavingStopped()).toBe(false);
    });
    expect(await readFile(home.workspaceId, home.repositoryId, home.designPath)).toContain(
      "replicas: 9",
    );
    binding.stop();
  });
});
