import "fake-indexeddb/auto";

import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { clearAttempt, readAttempt, writeAttempt } from "@/scenario/storage/attempt";

import type { Design } from "kzkt/design/design";

/**
 * Where somebody left a scenario, across a reload and nowhere else.
 *
 * **The claim under test is that durability survived the move off Postgres and
 * the ceremony did not.** Phase 26 made an attempt a `Design` row so reopening
 * a problem gave back what you were drawing; Phase 35 keeps that and drops the
 * commits, branches and remote a row never needed. `docs/MILESTONE-35.md`
 *
 * `fake-indexeddb` is not optional here for `filesystem.ts`'s reason: `new FS`
 * opens the database in its CONSTRUCTOR, so it has to exist before the module
 * under test is evaluated.
 */

const SCENARIO = "checkout.fan-out";

/** Distinct per test, so one test's attempt is never another's fixture. */
const freshAccount = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

const seed = (title: string): Design => createSeedDesign(() => crypto.randomUUID(), title);

const scaledTo = (design: Design, replicas: number): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({ ...node, replicas })),
});

describe("an attempt nobody has made", () => {
  it("is absent rather than empty, so the scenario seeds its own starter", async () => {
    expect(await readAttempt(freshAccount(), SCENARIO)).toBeUndefined();
  });
});

describe("an attempt that has been written", () => {
  it("comes back after what would be a reload", async () => {
    const account = freshAccount();
    const design = scaledTo(seed("Checkout"), 7);

    await writeAttempt(account, SCENARIO, { design, workload: undefined });

    // The whole reason this storage exists: reopening a problem gives back
    // what was being drawn rather than the starter again.
    expect(await readAttempt(account, SCENARIO)).toEqual({ design, workload: undefined });
  });

  it("carries the traffic it was being run under", async () => {
    const account = freshAccount();
    const design = seed("Checkout");
    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "any");

    await writeAttempt(account, SCENARIO, { design, workload });

    expect((await readAttempt(account, SCENARIO))?.workload).toEqual(workload);
  });

  it("is overwritten rather than appended to, because there is no history here", async () => {
    const account = freshAccount();
    const design = seed("Checkout");

    await writeAttempt(account, SCENARIO, { design: scaledTo(design, 3), workload: undefined });
    await writeAttempt(account, SCENARIO, { design: scaledTo(design, 9), workload: undefined });

    expect((await readAttempt(account, SCENARIO))?.design.nodes[0]?.replicas).toBe(9);
  });

  it("belongs to one account, not to the browser", async () => {
    const account = freshAccount();
    await writeAttempt(account, SCENARIO, { design: seed("Mine"), workload: undefined });

    // Narrower than the decision required — it only asked that an attempt not
    // follow you to another machine. Every other browser store in this app is
    // per account, and one that is not would be the leak.
    expect(await readAttempt(`${account}-someone-else`, SCENARIO)).toBeUndefined();
  });

  it("belongs to one scenario", async () => {
    const account = freshAccount();
    await writeAttempt(account, SCENARIO, { design: seed("Mine"), workload: undefined });

    expect(await readAttempt(account, "search.read-path")).toBeUndefined();
  });

  it("is gone once cleared, so starting again starts from the starter", async () => {
    const account = freshAccount();
    await writeAttempt(account, SCENARIO, { design: seed("Mine"), workload: undefined });

    await clearAttempt(account, SCENARIO);

    expect(await readAttempt(account, SCENARIO)).toBeUndefined();
  });

  it("clears an attempt that was never made, rather than throwing", async () => {
    await expect(clearAttempt(freshAccount(), SCENARIO)).resolves.toBeUndefined();
  });
});

describe("an attempt this version cannot read", () => {
  it("is treated as absent, so a scenario still opens", async () => {
    const account = freshAccount();
    await writeAttempt(account, SCENARIO, { design: seed("Mine"), workload: undefined });

    // Written over with something that is not a design file at all. The
    // conservative end: reseed the starter rather than refuse to open a
    // problem because of a file nobody can see.
    const { default: FS } = await import("@isomorphic-git/lightning-fs");
    await new FS(`kzkt-attempts-${account}`).promises.writeFile(
      `/${SCENARIO}.design.yaml`,
      "this is not yaml: [",
      "utf8",
    );

    expect(await readAttempt(account, SCENARIO)).toBeUndefined();
  });
});
