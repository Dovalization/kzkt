import { createSeedDesign } from "kzkt/design/new-design";
import { createDesignStore } from "kzkt/design/store";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const commitDesign = vi.fn();
vi.mock("@/app/repositories/actions", () => ({
  commitDesign: (...args: unknown[]) => commitDesign(...args),
}));

import { createCommitter } from "@/components/canvas/commit-sink";

import type { SyncSnapshot } from "@/components/canvas/commit-sink";

/**
 * What the sync indicator is told, which is the only thing it can draw.
 *
 * **A `dom` test rather than a `node` one because of the mock, not the DOM.**
 * `commit-sink.ts` imports a `"use server"` module that reaches Prisma at
 * import time; the sink itself renders nothing. What is under test is the
 * snapshot stream, so the assertions are on what `report` was called with.
 *
 * The case worth having a test for at all is the one below: a commit that
 * LANDED and was reported as `dirty`, because the snapshot was computed one
 * step before the fact it describes.
 */

const HOME = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
  designPath: "checkout.design.yaml",
  branch: "main",
  headSha: "aaaaaaa",
  text: "schema: sdc/design@2\ntitle: Checkout\n",
};

const committed = { outcome: "committed" as const, sha: "bbbbbbb" };

/**
 * Past the debounce, then far enough for the write's own promise chain — and
 * `advanceTimersByTimeAsync` is what flushes it, because a real `setTimeout`
 * under fake timers never fires.
 */
const past = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
};

describe("what the sink reports after a commit lands", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    commitDesign.mockReset();
    commitDesign.mockResolvedValue({
      success: true,
      data: { result: committed, sha: committed.sha },
    });
  });

  // Restored, because fake timers are global: leaving them installed hangs
  // every later suite in this project that waits on a real one.
  afterEach(() => {
    vi.useRealTimers();
  });

  const edit = () => {
    const design = createSeedDesign(() => crypto.randomUUID());
    const nodeId = design.nodes[0]?.id ?? "";
    const store = createDesignStore(design, createDefaultWorkload(nodeId));
    const seen: SyncSnapshot[] = [];
    const committer = createCommitter(store, HOME, (snapshot) => seen.push({ ...snapshot }));

    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
    return { store, seen, committer };
  };

  it("says clean, and says it after the entries are marked persisted", async () => {
    const { store, seen, committer } = edit();
    expect(seen.at(-1)?.state).toBe("dirty");

    await past(31_000);

    // `markPersisted` runs in `startAutosave`'s `.then`, strictly after the
    // write resolves — so the publish INSIDE the write still sees the old
    // `persistedThrough`. Without a republish on that field the indicator sticks
    // on "Uncommitted" over a commit that landed, until the next edit.
    expect(store.getState().persistedThrough).toBe(1);
    expect(seen.at(-1)?.state).toBe("clean");
    expect(seen.at(-1)?.basedOn).toBe(committed.sha);

    committer.stop();
  });

  it("passes through committing on the way, so the wait is visible", async () => {
    const { seen, committer } = edit();

    await past(31_000);

    expect(seen.map((snapshot) => snapshot.state)).toContain("committing");
    committer.stop();
  });

  it("stays dirty when the write is refused, because the work is still only here", async () => {
    commitDesign.mockResolvedValue({ success: false, message: "no such branch" });
    const { store, seen, committer } = edit();

    await past(31_000);

    expect(store.getState().persistedThrough).toBe(0);
    expect(seen.at(-1)?.state).toBe("unreachable");

    committer.stop();
  });
});
