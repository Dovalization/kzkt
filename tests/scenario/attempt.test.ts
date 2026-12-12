import "fake-indexeddb/auto";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import {
  clearAttempt,
  ensureAccountAttemptCopied,
  readAttempt,
  writeAttempt,
} from "@/scenario/storage/attempt";

import type { Attempt } from "@/scenario/storage/attempt";
import type { Design } from "kzkt/design/design";

/**
 * Where somebody left a scenario, across a reload and nowhere else.
 *
 * **The claim under test is that durability survived the move off Postgres and
 * the ceremony did not.** Phase 26 made an attempt a `Design` row so reopening
 * a problem gave back what you were drawing; Phase 35 keeps that and drops the
 * commits, branches and remote a row never needed. Phase 35
 *
 * `fake-indexeddb` is not optional here for `filesystem.ts`'s reason: `new FS`
 * opens the database in its CONSTRUCTOR, so it has to exist before the module
 * under test is evaluated.
 */

/** Distinct per test, because every attempt is in one store, keyed by scenario. */
const freshScenario = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-").toLowerCase();

const seed = (title: string): Design => buildSeedDesign(() => crypto.randomUUID(), title);

const scaledTo = (design: Design, replicas: number): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({ ...node, replicas })),
});

/** The attempt that a read found, or nothing. */
const readSaved = async (scenarioId: string): Promise<Attempt | undefined> => {
  const found = await readAttempt(scenarioId);
  return found.kind === "read" ? found.attempt : undefined;
};

/** A file in the shared store that this build refuses: the one version the chain cannot carry. */
const UNREADABLE_TEXT = "schema: sdc/design@1\n";

const writeSharedText = async (scenarioId: string, text: string) => {
  const { default: FS } = await import("@isomorphic-git/lightning-fs");
  const fs = new FS("kzkt-shared-attempts").promises;
  await fs.writeFile(`/${scenarioId}.design.yaml`, text, "utf8");
  await fs.flush();
};

const writeAccountAttempt = async (accountId: string, scenarioId: string, design: Design) => {
  const { default: FS } = await import("@isomorphic-git/lightning-fs");
  const fs = new FS(`kzkt-attempts-${accountId}`).promises;
  await fs.writeFile(
    `/${scenarioId}.design.yaml`,
    toDesignText(toDesignDocument(design, undefined)),
    "utf8",
  );
  await fs.flush();
};

describe("an attempt nobody has made", () => {
  it("is absent rather than empty, so the scenario seeds its own starter", async () => {
    expect(await readSaved(freshScenario())).toBeUndefined();
  });
});

describe("an attempt that has been written", () => {
  it("comes back after what would be a reload", async () => {
    const scenarioId = freshScenario();
    const design = scaledTo(seed("Checkout"), 7);

    await writeAttempt(scenarioId, { design, workload: undefined });

    // The whole reason this storage exists: reopening a problem gives back
    // what was being drawn rather than the starter again.
    expect(await readSaved(scenarioId)).toEqual({ design, workload: undefined });
  });

  it("carries the traffic it was being run under", async () => {
    const scenarioId = freshScenario();
    const design = seed("Checkout");
    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "any");

    await writeAttempt(scenarioId, { design, workload });

    expect((await readSaved(scenarioId))?.workload).toEqual(workload);
  });

  it("is overwritten rather than appended to, because there is no history here", async () => {
    const scenarioId = freshScenario();
    const design = seed("Checkout");

    await writeAttempt(scenarioId, { design: scaledTo(design, 3), workload: undefined });
    await writeAttempt(scenarioId, { design: scaledTo(design, 9), workload: undefined });

    expect((await readSaved(scenarioId))?.design.nodes[0]?.replicas).toBe(9);
  });

  it("belongs to one scenario", async () => {
    const scenarioId = freshScenario();
    await writeAttempt(scenarioId, { design: seed("Mine"), workload: undefined });

    expect(await readSaved(`${scenarioId}-other`)).toBeUndefined();
  });

  it("is gone once cleared, so starting again starts from the starter", async () => {
    const scenarioId = freshScenario();
    await writeAttempt(scenarioId, { design: seed("Mine"), workload: undefined });

    await clearAttempt(scenarioId);

    expect(await readSaved(scenarioId)).toBeUndefined();
  });

  it("clears an attempt that was never made, rather than throwing", async () => {
    await expect(clearAttempt(freshScenario())).resolves.toBeUndefined();
  });
});

describe("an account's attempt from before ADR-047", () => {
  it("is copied to the shared store the first time, and the old copy stays", async () => {
    const scenarioId = freshScenario();
    const design = seed("Kept by the account");
    await writeAccountAttempt("copy-first", scenarioId, design);

    await ensureAccountAttemptCopied("copy-first", scenarioId);

    expect((await readSaved(scenarioId))?.design.title).toBe("Kept by the account");
  });

  it("does not write over an attempt the shared store already has", async () => {
    const scenarioId = freshScenario();
    await writeAttempt(scenarioId, { design: seed("Already shared"), workload: undefined });
    await writeAccountAttempt("copy-over", scenarioId, seed("Kept by the account"));

    await ensureAccountAttemptCopied("copy-over", scenarioId);

    expect((await readSaved(scenarioId))?.design.title).toBe("Already shared");
  });

  it("is copied once, so a cleared attempt does not come back", async () => {
    const scenarioId = freshScenario();
    await writeAccountAttempt("copy-once", scenarioId, seed("Kept by the account"));
    await ensureAccountAttemptCopied("copy-once", scenarioId);
    await clearAttempt(scenarioId);

    await ensureAccountAttemptCopied("copy-once", scenarioId);

    expect(await readSaved(scenarioId)).toBeUndefined();
  });

  it("makes no store for an account that never had one", async () => {
    await ensureAccountAttemptCopied("copy-none", freshScenario());

    const names = (await indexedDB.databases()).map(({ name }) => name);
    expect(names).toContain("kzkt-shared-attempts");
    expect(names).not.toContain("kzkt-attempts-copy-none");
  });
});

describe("an attempt of the old line", () => {
  const OLD_TEXT = [
    "schema: sdc/design@7",
    "title: Old",
    "nodes:",
    "  api:",
    "    component: compute.app_server",
    "    replicas: 1",
    "edges: {}",
    "",
  ].join("\n");

  const readSharedText = async (scenarioId: string): Promise<string> => {
    const { default: FS } = await import("@isomorphic-git/lightning-fs");
    const fs = new FS("kzkt-shared-attempts").promises;
    return String(await fs.readFile(`/${scenarioId}.design.yaml`, "utf8"));
  };

  it("converts on read, and the stored file is in the current format at once", async () => {
    const scenarioId = freshScenario();
    await writeSharedText(scenarioId, OLD_TEXT);

    const attempt = await readSaved(scenarioId);

    expect(attempt?.design.nodes.map((node) => node.componentId)).toEqual(["app-server"]);
    expect(await readSharedText(scenarioId)).toMatch(/^schema: kzkt\/design@1\n/);
  });

  it("is not written when it is already in the current format", async () => {
    const scenarioId = freshScenario();
    const design = seed("Current");
    const text = toDesignText(toDesignDocument(design));
    await writeSharedText(scenarioId, text);

    await readSaved(scenarioId);

    expect(await readSharedText(scenarioId)).toBe(text);
  });
});

describe("an attempt this build cannot read", () => {
  it("keeps the stored bytes and the reason, so the scenario can offer the file", async () => {
    const scenarioId = freshScenario();
    await writeSharedText(scenarioId, UNREADABLE_TEXT);

    const found = await readAttempt(scenarioId);

    expect(found.kind).toBe("unreadable");
    if (found.kind !== "unreadable") return;
    expect(found.text).toBe(UNREADABLE_TEXT);
    expect(found.reason).toContain("schema");
  });

  it("says why when the file is not YAML at all, and is not taken for absent", async () => {
    const scenarioId = freshScenario();
    await writeAttempt(scenarioId, { design: seed("Mine"), workload: undefined });
    await writeSharedText(scenarioId, "this is not yaml: [");

    const found = await readAttempt(scenarioId);

    expect(found.kind).toBe("unreadable");
    expect(found.kind === "unreadable" && found.text).toBe("this is not yaml: [");
  });

  it("is none, not unreadable, when nobody saved one", async () => {
    expect(await readAttempt(freshScenario())).toEqual({ kind: "none" });
  });
});
