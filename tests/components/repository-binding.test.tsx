import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { createSeedDesign } from "kzkt/design/new-design";
import { createDesignStore } from "kzkt/design/store";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pushCommits = vi.fn();
/*
 * Both actions, because the binding calls both — and a missing export here is
 * not a compile error, it is a synchronous throw at the call site that Vitest
 * reports as an unhandled rejection rather than a failure. `deleteRemoteBranch`
 * has no test of its own yet and is stubbed to the shape a caller expects.
 */
vi.mock("@/app/designs/repository-actions", () => ({
  pushCommits: (...args: unknown[]) => pushCommits(...args),
  listRemoteBranches: async () => ({ success: true, data: [] }),
  deleteRemoteBranch: async () => ({ success: true, data: { kind: "absent" } }),
}));

import { bindRepository } from "@/components/canvas/repository-binding";
import { toRepositoryId } from "@/workspace/repository";
import { listBranches } from "@/workspace/storage/branches";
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

/** Every commit landed, under a sha the remote chose. */
const allLanded = (commits: unknown) => ({
  success: true,
  data: {
    kind: "pushed",
    landed: (commits as { localOid: string }[]).map((each, index) => ({
      localOid: each.localOid,
      sha: `${"b".repeat(39)}${(index + 1).toString()}`,
    })),
  },
});

/** What `pushCommits` was told to send, on its last call. */
const sent = () =>
  (pushCommits.mock.calls.at(-1)?.[1] ?? []) as { localOid: string; message: string }[];
const targetBranch = () => (pushCommits.mock.calls.at(-1)?.[0] as { branch: string }).branch;

/**
 * A design, and the file a repository would hold for it.
 *
 * **Derived rather than written by hand**, and that is load-bearing: the
 * working copy seeds from `home.remote.text` and then the first write serialises the
 * store, so a hand-typed literal opens the design already modified — a diff
 * nobody made, against a file nobody touched. Deriving it is also what proves
 * the byte-identical claim rather than asserting it.
 */
const bound = async () => {
  const design = createSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id ?? "";
  const workload = createDefaultWorkload(nodeId);
  const store = createDesignStore(design, workload);
  const seen: LocalRepositorySnapshot[] = [];

  const home = {
    ...HOME,
    // A fresh workspace per test, so IndexedDB state cannot leak between them.
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    remote: { ...HOME.remote, text: toDesignText(toDesignDocument(design, workload)) },
  };

  const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }));
  await binding.ready;

  return { store, seen, binding, nodeId, home };
};

describe("binding a design to its repository", () => {
  beforeEach(() => {
    pushCommits.mockReset();
    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
  });

  it("writes the working tree without committing anything", async () => {
    const { store, seen, nodeId } = await bound();

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    // The whole phase, in one assertion: an edit reached the disk and no commit
    // was made, and nothing was scheduled to make one.
    expect(pushCommits).not.toHaveBeenCalled();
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
    expect(pushCommits).toHaveBeenCalledOnce();
    expect(seen.at(-1)?.state).toBe("saved");
    expect(seen.at(-1)?.changes).toEqual([]);
  });

  it("says the work is only on this device when the push fails", async () => {
    pushCommits.mockResolvedValue({
      success: true,
      data: { kind: "refused", landed: [], reason: { kind: "failed", reason: "network" } },
    });

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 4 }, "scaled it to 4");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("scale the app tier");

    // The commit is real and local; only the push failed. `unreachable` beats
    // `unpushed` because the reason it has not travelled is the failure.
    expect(seen.at(-1)?.state).toBe("unreachable");
    expect(seen.at(-1)?.failure).toBe("network");
  });

  it("makes no push when there is nothing to commit", async () => {
    const { binding } = await bound();

    await binding.commit("nothing changed");

    // An empty commit is not a thing a person meant to make, and pushing one
    // would spend a request saying so.
    expect(pushCommits).not.toHaveBeenCalled();
  });

  it("carries the message somebody wrote, rather than drafting one", async () => {
    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "scaled it to 5");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("raise checkout capacity");

    // `wip: 2 changes` was the fallback when commits happened on a timer and
    // nobody was there to name them. Nothing generates a message any more — and
    // the command log went with it: the write path took the history ONLY to
    // draft that fallback, so deleting the fallback made the parameter
    // unreachable and the compiler said so.
    expect(sent().map((each) => each.message)).toEqual(["raise checkout capacity"]);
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
    pushCommits.mockReset();
    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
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
    expect(targetBranch()).toBe("sale-prep");
    expect(seen.at(-1)?.branch).toBe("sale-prep");
  });

  it("can be retried after a failure, without inventing an edit", async () => {
    pushCommits.mockResolvedValue({
      success: true,
      data: { kind: "refused", landed: [], reason: { kind: "failed", reason: "network" } },
    });

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");
    expect(seen.at(-1)?.state).toBe("unreachable");

    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
    await binding.push();

    // Defect 2: `commit` was the only caller of the write path and returns
    // early when there is nothing to commit, so the one state the risk section
    // is about had no action attached to it.
    expect(seen.at(-1)?.state).toBe("saved");
  });

  it("sends every commit the remote has not seen, under its own message", async () => {
    pushCommits.mockResolvedValue({
      success: true,
      data: { kind: "refused", landed: [], reason: { kind: "failed", reason: "network" } },
    });

    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("raise checkout capacity");

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 3 }, "scaled it to 3");
    await vi.waitFor(() => expect(seen.at(-1)?.changes).toHaveLength(1));

    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
    await binding.commit("and again for the sale");

    // Defect 3: the predecessor sent the current document as ONE commit, so
    // the first of these would have arrived labelled with the second's words.
    expect(sent().map((each) => each.message)).toEqual([
      "raise checkout capacity",
      "and again for the sale",
    ]);
  });

  it("does not claim a network failure when there is nowhere to push", async () => {
    const { store, binding, seen, nodeId, home } = await bound();
    await binding.startBranch("legacy");

    // What a working copy from an older build looks like: a branch with no
    // record of where the remote's copy of that line begins.
    const { workspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await workspaceFilesystem(home.workspaceId).promises.unlink(
      `/${home.repositoryId}/.git/refs/remotes/origin/legacy`,
    );

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "scaled it to 5");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("work that cannot travel");

    /*
     * The provider was never asked, so saying the repository could not be
     * reached would be a claim about the network that nobody checked. The
     * commit landed and is here alone, which is what `unpushed` means.
     */
    expect(pushCommits).not.toHaveBeenCalled();
    expect(seen.at(-1)?.state).toBe("unpushed");
    expect(seen.at(-1)?.failure).toContain("no record of where legacy begins");
  });

  it("resumes from what landed rather than sending it all again", async () => {
    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("first");

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 3 }, "scaled it to 3");
    await vi.waitFor(() => expect(seen.at(-1)?.changes).toHaveLength(1));
    await binding.commit("second");

    // A partial push is a real state, so what already arrived must not be
    // offered again — the remote would take it twice.
    expect(sent().map((each) => each.message)).toEqual(["second"]);
  });
});

describe("reopening a design that has uncommitted work", () => {
  beforeEach(() => {
    pushCommits.mockReset();
    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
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
      createSeedDesign(() => crypto.randomUUID()),
      createDefaultWorkload(nodeId),
    );
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(reopened, home, (snapshot) => seen.push({ ...snapshot }));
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
    pushCommits.mockReset();
    pushCommits.mockImplementation((_target, commits) => allLanded(commits));
  });

  /** The same design under a different title, as the remote would hold it. */
  const theirs = (store: ReturnType<typeof createDesignStore>): string => {
    const { design, workload } = store.getState();
    return toDesignText(toDesignDocument({ ...design, title: "Theirs" }, workload));
  };

  it("takes the remote's version when there is nothing here to lose", async () => {
    const { store, binding, home } = await bound();

    await binding.pull({
      sha: "ccccccccccccccccccccccccccccccccccccccc1",
      files: [{ path: home.designPath, text: theirs(store) }],
    });

    expect(store.getState().design.title).toBe("Theirs");
    expect(await readFile(home.workspaceId, home.repositoryId, home.designPath)).toContain(
      "Theirs",
    );
  });

  it("leaves the tree alone when there are uncommitted edits, and says why", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.pull({
      sha: "ccccccccccccccccccccccccccccccccccccccc1",
      files: [{ path: home.designPath, text: remote }],
    });

    // A design is one file, so both sides changed the same thing. Overwriting
    // is the one answer that loses work silently.
    expect(store.getState().design.title).not.toBe("Theirs");
    expect(seen.at(-1)?.state).toBe("behind");
    expect(seen.at(-1)?.failure).toContain("work of its own");

    /*
     * **The bytes travel with the refusal**, which is what turns this from a
     * dead end into a comparison — and is the whole of Phase 39's Step 0. It
     * used to end at the sentence, which a panel can print and nothing can act
     * on. The sentence lost "Start a branch to keep it" at the same time:
     * branching is one of three answers now rather than the only offer.
     */
    expect(seen.at(-1)?.diverged?.sha).toBe("ccccccccccccccccccccccccccccccccccccccc1");
    expect(seen.at(-1)?.diverged?.text).toBe(remote);
  });

  it("leaves the tree alone when a commit has not been pushed", async () => {
    pushCommits.mockResolvedValue({
      success: true,
      data: { kind: "refused", landed: [], reason: { kind: "failed", reason: "network" } },
    });

    const { store, binding, seen, home, nodeId } = await bound();
    const remote = theirs(store);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale the app tier");

    await binding.pull({
      sha: "ccccccccccccccccccccccccccccccccccccccc1",
      files: [{ path: home.designPath, text: remote }],
    });

    expect(store.getState().design.title).not.toBe("Theirs");
    expect(seen.at(-1)?.state).toBe("behind");
  });

  it("does nothing while HEAD is on a branch the page is not about", async () => {
    const { store, binding, home } = await bound();
    await binding.startBranch("sale-prep");

    await binding.pull({
      sha: "ccccccccccccccccccccccccccccccccccccccc1",
      files: [{ path: home.designPath, text: theirs(store) }],
    });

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
     * This pinned the opposite until the branch became part of a design's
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
      createSeedDesign(() => crypto.randomUUID()),
      createDefaultWorkload(first.nodeId),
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

  it("records the remote's sha, so the next push builds on it", async () => {
    const { store, binding, seen, home, nodeId } = await bound();
    await binding.pull({
      sha: "ccccccccccccccccccccccccccccccccccccccc1",
      files: [{ path: home.designPath, text: theirs(store) }],
    });

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 4 }, "scaled it to 4");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));
    await binding.commit("scale after taking theirs");

    // Defect 4: the store used to learn and the repository did not, so a push
    // after a rebase still built on the commit the OLD remote had.
    expect(pushCommits.mock.calls.at(-1)?.[2]).toBe("ccccccccccccccccccccccccccccccccccccccc1");
  });

  it("pairs a copy that predates push tracking when its content still matches", async () => {
    // A commit that did not travel, which is the case that matters: a CLEAN
    // copy is already handled by fast-forwarding, and it is the one with local
    // work that used to be stuck with nowhere to push.
    pushCommits.mockResolvedValue({
      success: true,
      data: { kind: "refused", landed: [], reason: { kind: "failed", reason: "network" } },
    });

    const first = await bound();
    const remote = first.home.remote.text;
    first.store
      .getState()
      .dispatch({ op: "setReplicas", nodeId: first.nodeId, replicas: 8 }, "scaled it to 8");
    await vi.waitFor(() => expect(first.seen.at(-1)?.state).toBe("uncommitted"));
    await first.binding.commit("work that did not travel");
    first.binding.stop();

    /*
     * Now make it look like a copy from before the remote's sha was recorded:
     * the base ref is there, its partner is not. Pairing them is a TEST rather
     * than a guess — the base commit's content is what the remote held when it
     * was taken, so if that still matches what the remote holds now, the
     * remote has not moved and `headSha` is a correct partner. Correct by the
     * pair's own definition, since it records "the local commit whose content
     * the remote has". `docs/MILESTONE-33.md`
     */
    const { workspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await workspaceFilesystem(first.home.workspaceId).promises.unlink(
      `/${first.home.repositoryId}/.git/refs/kzkt/remote/main`,
    );

    pushCommits.mockReset();
    pushCommits.mockImplementation((_target, commits) => allLanded(commits));

    const reopened = createDesignStore(
      createSeedDesign(() => crypto.randomUUID()),
      createDefaultWorkload(first.nodeId),
    );
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(
      reopened,
      { ...first.home, remote: { ...first.home.remote, headSha: "e".repeat(40), text: remote } },
      (snapshot) => seen.push({ ...snapshot }),
    );
    await binding.ready;
    await binding.push();

    // Without the pair this reads "start a branch to keep it" and the work can
    // never leave the browser. With it, the stranded commit builds on the sha
    // the remote actually gave us.
    expect(pushCommits).toHaveBeenCalled();
    expect(pushCommits.mock.calls.at(-1)?.[2]).toBe("e".repeat(40));
    expect(seen.at(-1)?.state).toBe("saved");
    binding.stop();
  });

  it("refuses to pair one whose content the remote no longer holds", async () => {
    const first = await bound();
    const theirText = theirs(first.store);
    first.binding.stop();

    const { workspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await workspaceFilesystem(first.home.workspaceId).promises.unlink(
      `/${first.home.repositoryId}/.git/refs/kzkt/remote/main`,
    );

    const reopened = createDesignStore(
      createSeedDesign(() => crypto.randomUUID()),
      createDefaultWorkload(first.nodeId),
    );
    const seen: LocalRepositorySnapshot[] = [];
    const binding = bindRepository(
      reopened,
      { ...first.home, remote: { ...first.home.remote, headSha: "e".repeat(40), text: theirText } },
      (snapshot) => seen.push({ ...snapshot }),
    );
    await binding.ready;

    // The remote moved while this copy sat here, so there is no pair to claim
    // — and this is the diverged case rather than a state of its own. Taking
    // the remote's bytes is right, because there was nothing local to lose.
    expect(reopened.getState().design.title).toBe("Theirs");
    binding.stop();
  });

  it("takes it on reopen, without asking the provider for anything", async () => {
    const first = await bound();
    const remote = theirs(first.store);
    first.binding.stop();

    // A reload: the working copy survives, and the page carries the branch it
    // just resolved — so the ordinary reopen-somewhere-else case costs nothing.
    const reopened = createDesignStore(
      createSeedDesign(() => crypto.randomUUID()),
      createDefaultWorkload(first.nodeId),
    );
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
      () => undefined,
    );
    await binding.ready;

    expect(reopened.getState().design.title).toBe("Theirs");
    binding.stop();
  });
});
