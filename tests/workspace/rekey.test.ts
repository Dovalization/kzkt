import "fake-indexeddb/auto";

import { createSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import { readAttempt, writeAttempt } from "@/scenario/storage/attempt";
import { commits } from "@/workspace/storage/history";
import { rekeyStores } from "@/workspace/storage/rekey";
import { createScratchDesign } from "@/workspace/storage/scratch";
import { readFile } from "@/workspace/storage/working-tree";
import { readRepositories } from "@/workspace/storage/workspace";

/**
 * Moving what a browser holds from one account id to another.
 *
 * **The part of Phase 36 that can lose a design.** A workspace holds
 * repositories with no remote by definition, so the copy is the only thing
 * standing between the adapter's removal and work that exists nowhere else.
 * `docs/MILESTONE-36.md`
 *
 * What is worth pinning is not that bytes move — it is that a REPOSITORY moves:
 * `.git` and all, so the copy is still a repository that can be committed to
 * and pushed, rather than a directory of files that used to be one.
 */

const AUTHOR = { name: "Ada", email: "ada@example.test" };

const counted = () => {
  const at = { n: 0 };
  return () => {
    at.n += 1;
    return `id-${at.n.toString()}`;
  };
};

/** Distinct per test, so one test's stores are never another's fixture. */
const freshId = (suffix: string): string =>
  `${(expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-")}-${suffix}`;

describe("moving a workspace to a new account id", () => {
  it("takes the repository with it, still a repository", async () => {
    const from = freshId("old");
    const to = freshId("new");
    const { repositoryId, design } = await createScratchDesign(from, {
      title: "Payments",
      author: AUTHOR,
      id: counted(),
    });

    expect(await rekeyStores(from, to)).toBe(true);

    // The design is there, and so is the history — which is what makes this a
    // repository rather than a directory of files that used to be one.
    expect(await readFile(to, repositoryId, `${design}.design.yaml`)).toContain("Payments");
    expect(await commits(to, repositoryId)).toHaveLength(1);

    const [moved] = await readRepositories(to);
    expect(moved?.designs).toEqual([design]);
  });

  it("takes the scenario attempts too, which are a second store", async () => {
    const from = freshId("old");
    const to = freshId("new");
    const design = createSeedDesign(() => crypto.randomUUID(), "Mid-attempt");
    await writeAttempt(from, "checkout.fan-out", { design, workload: undefined });

    expect(await rekeyStores(from, to)).toBe(true);

    // Two stores are keyed by account, and a copier that knew about one would
    // lose the other silently — which is how progress on a scenario goes
    // missing without anybody being told.
    expect((await readAttempt(to, "checkout.fan-out"))?.design.title).toBe("Mid-attempt");
    expect(await readAttempt(from, "checkout.fan-out")).toBeUndefined();
  });

  it("leaves nothing behind under the old id", async () => {
    const from = freshId("old");
    const to = freshId("new");
    await createScratchDesign(from, { title: "Payments", author: AUTHOR, id: counted() });

    await rekeyStores(from, to);

    // Deleted rather than left beside its replacement: two stores holding the
    // same design is the thing a reader cannot tell apart from a bug.
    expect(await readRepositories(from)).toEqual([]);
  });
});

describe("a copy that should not happen", () => {
  it("does nothing when the two ids are the same", async () => {
    const id = freshId("same");
    await createScratchDesign(id, { title: "Payments", author: AUTHOR, id: counted() });

    expect(await rekeyStores(id, id)).toBe(false);
    // The guard is what stops this deleting the store it just copied into.
    expect(await readRepositories(id)).toHaveLength(1);
  });

  it("does nothing when there was never anything to move", async () => {
    expect(await rekeyStores(freshId("empty"), freshId("new"))).toBe(false);
  });

  it("refuses to write over a workspace that has been used since", async () => {
    const from = freshId("old");
    const to = freshId("new");
    await createScratchDesign(from, { title: "Old", author: AUTHOR, id: counted() });
    await createScratchDesign(to, { title: "Newer", author: AUTHOR, id: counted() });

    // What makes this safe to run on every load. A second pass must not
    // overwrite work somebody did under the new id in between.
    expect(await rekeyStores(from, to)).toBe(false);

    const [kept] = await readRepositories(to);
    expect(kept?.designs).toEqual(["newer"]);
    // And the source is left alone rather than deleted on a copy that did not
    // happen — a refusal is not a licence to destroy the thing it refused.
    expect(await readRepositories(from)).toHaveLength(1);
  });
});
