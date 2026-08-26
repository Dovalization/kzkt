import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { createSeedDesign } from "kzkt/design/new-design";
import { createDesignStore } from "kzkt/design/store";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { beforeEach, describe, expect, it, vi } from "vitest";

const commitDesign = vi.fn();
vi.mock("@/app/repositories/actions", () => ({
  commitDesign: (...args: unknown[]) => commitDesign(...args),
}));

import { bindRepository, repositoryIdFor } from "@/components/canvas/repository-binding";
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

const HOME = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
  designPath: "checkout.design.yaml",
  branch: "main",
  headSha: "aaaaaaa",
  workspaceId: "test-user",
  author: { name: "Ada", email: "ada@example.com" },
};

const pushed = { kind: "committed" as const, sha: "bbbbbbb" };

/**
 * A design, and the file a repository would hold for it.
 *
 * **Derived rather than written by hand**, and that is load-bearing: the
 * working copy seeds from `home.text` and then the first write serialises the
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
    text: toDesignText(toDesignDocument(design, workload)),
  };

  const binding = bindRepository(store, home, (snapshot) => seen.push({ ...snapshot }));
  await binding.ready;

  return { store, seen, binding, nodeId, home };
};

describe("binding a design to its repository", () => {
  beforeEach(() => {
    commitDesign.mockReset();
    commitDesign.mockResolvedValue({ success: true, data: pushed });
  });

  it("writes the working tree without committing anything", async () => {
    const { store, seen, nodeId } = await bound();

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    // The whole phase, in one assertion: an edit reached the disk and no commit
    // was made, and nothing was scheduled to make one.
    expect(commitDesign).not.toHaveBeenCalled();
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
    expect(commitDesign).toHaveBeenCalledOnce();
    expect(seen.at(-1)?.state).toBe("saved");
    expect(seen.at(-1)?.changes).toEqual([]);
  });

  it("says the work is only on this device when the push fails", async () => {
    commitDesign.mockResolvedValue({
      success: true,
      data: { kind: "failed", reason: "network" },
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
    expect(commitDesign).not.toHaveBeenCalled();
  });

  it("carries the message somebody wrote, rather than drafting one", async () => {
    const { store, binding, seen, nodeId } = await bound();
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 5 }, "scaled it to 5");
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe("uncommitted"));

    await binding.commit("raise checkout capacity");

    // `wip: 2 changes` was the fallback when commits happened on a timer and
    // nobody was there to name them. Nothing generates a message any more — and
    // the command log went with it: `commitDesign` took the history ONLY to
    // draft that fallback, so deleting the fallback made the parameter
    // unreachable and the compiler said so.
    expect(commitDesign).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      HOME.headSha,
      "raise checkout capacity",
    );
  });
});

describe("reopening a design that has uncommitted work", () => {
  beforeEach(() => {
    commitDesign.mockReset();
    commitDesign.mockResolvedValue({ success: true, data: pushed });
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
    expect(await readFile(home.workspaceId, repositoryIdFor(home), home.designPath)).toContain(
      "replicas: 9",
    );
    expect(seen.at(-1)?.state).toBe("uncommitted");
    binding.stop();
  });
});
