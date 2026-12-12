import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commit, readLog } from "@/workspace/storage/history";
import {
  initRepository,
  moveFile,
  readChanges,
  readFile,
  readFileAt,
  writeFile,
} from "@/workspace/storage/working-tree";

/**
 * A rename of a design in this browser, as the working tree sees it.
 *
 * The text comes from the caller, the old file goes, and nothing is committed
 * until somebody asks. Plan 4, step 1.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const FROM = "checkout.design.yaml";
const TO = "checkout-v2.design.yaml";

const freshRepository = async (): Promise<{ workspace: string; repo: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  const repo = "designs";
  await initRepository(workspace, repo);
  return { workspace, repo };
};

describe("moving a file in the working tree", () => {
  it("writes the text at the new path and removes the old one", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, FROM, "title: Checkout\n");

    await moveFile(workspace, repo, { from: FROM, to: TO, text: "title: Checkout v2\n" });

    expect(await readFile(workspace, repo, TO)).toBe("title: Checkout v2\n");
    expect(await readFile(workspace, repo, FROM)).toBeUndefined();
  });

  it("commits nothing, and a commit afterwards holds only the new path", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, FROM, "title: Checkout\n");
    await commit(workspace, repo, "Add checkout", AUTHOR);

    await moveFile(workspace, repo, { from: FROM, to: TO, text: "title: Checkout\n" });

    expect(await readLog(workspace, repo)).toHaveLength(1);
    expect(await readChanges(workspace, repo)).toEqual(
      expect.arrayContaining([
        { path: FROM, kind: "deleted" },
        { path: TO, kind: "added" },
      ]),
    );

    await commit(workspace, repo, "Rename checkout to checkout-v2", AUTHOR);
    expect(await readChanges(workspace, repo)).toEqual([]);
    const [tip] = await readLog(workspace, repo);
    expect(await readFileAt(workspace, repo, tip?.oid ?? "", TO)).toBe("title: Checkout\n");
    expect(await readFileAt(workspace, repo, tip?.oid ?? "", FROM)).toBeUndefined();
  });

  it("moves a file that was never committed", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, FROM, "title: Checkout\n");

    await moveFile(workspace, repo, { from: FROM, to: `systems/${TO}`, text: "title: Checkout\n" });

    expect(await readChanges(workspace, repo)).toEqual([{ path: `systems/${TO}`, kind: "added" }]);
  });

  it("refuses a move onto its own path, which would remove the file it wrote", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, FROM, "title: Checkout\n");

    await expect(
      moveFile(workspace, repo, { from: FROM, to: FROM, text: "title: Other\n" }),
    ).rejects.toThrow();
    expect(await readFile(workspace, repo, FROM)).toBe("title: Checkout\n");
  });

  it("refuses a move onto another design, and changes neither", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, FROM, "title: Checkout\n");
    await writeFile(workspace, repo, TO, "title: Payments\n");

    await expect(
      moveFile(workspace, repo, { from: FROM, to: TO, text: "title: Checkout\n" }),
    ).rejects.toThrow();
    expect(await readFile(workspace, repo, FROM)).toBe("title: Checkout\n");
    expect(await readFile(workspace, repo, TO)).toBe("title: Payments\n");
  });
});
