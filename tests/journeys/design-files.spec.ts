import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

import {
  DESIGN_FILES,
  emptyWorkspace,
  openSharedPage,
  seedDesign,
  suiteState,
  waitForBoard,
} from "./workspace";

import type { OpenedDesign } from "./workspace";
import type { Page } from "@playwright/test";

interface DesignFile {
  nodes: Record<string, unknown>;
  workload: { rps: number; segments: Record<string, { rate: { share: number } }> };
}

const readDesignFile = (text: string): DesignFile => parse(text) as DesignFile;

/** The text in the export dialog, once the dialog has read the file. */
const exportedDesignFile = async (page: Page): Promise<DesignFile> => {
  const designFileText = page.getByRole("textbox", { name: "Design file" });
  await expect(designFileText).not.toHaveValue("");
  return readDesignFile(await designFileText.inputValue());
};

/**
 * A design file into the app and out of it again.
 *
 * The three tests share one seeded design, so they run in order in one worker, and the suite empties
 * the workspace when it ends.
 */
test.describe("a design file", () => {
  test.describe.configure({ mode: "default" });

  const source = readDesignFile(readFileSync(DESIGN_FILES.checkoutSync, "utf8"));
  const suite = suiteState<{ page: Page; seeded: OpenedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    const seeded = await seedDesign(page, DESIGN_FILES.checkoutSync);
    suite.set({ page, seeded });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  test("opens with the workload that the file carries", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);

    const workload = await page.evaluate(() => window.designStore?.getState().workload);
    const shares = Object.fromEntries(
      (workload?.segments ?? []).map((segment) => [
        segment.id,
        "share" in segment.rate ? segment.rate.share : undefined,
      ]),
    );

    expect(workload?.rps).toBe(source.workload.rps);
    expect(shares).toEqual({ checkout: 0.3, status: 0.7 });
  });

  test("the board exports the file that it opened", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);

    await page.getByRole("button", { name: /— main$/ }).click();
    await page.getByRole("button", { name: "Export design file" }).click();
    const exported = await exportedDesignFile(page);

    expect(Object.keys(exported.nodes)).toEqual(Object.keys(source.nodes));
    expect(exported.workload).toEqual(source.workload);
  });

  test("the designs list exports the same file", async () => {
    const { page, seeded } = suite.get();
    await page.goto("/designs");

    await page.getByRole("button", { name: `Export ${seeded.name}` }).click();
    const exported = await exportedDesignFile(page);

    expect(Object.keys(exported.nodes)).toEqual(Object.keys(source.nodes));
    expect(exported.workload).toEqual(source.workload);
  });

  test("keeps the design encrypted in this browser's storage", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);
    const nodeNames = Object.keys(source.nodes);

    const stored = await page.evaluate(async () => {
      const readValues = (name: string) =>
        new Promise<string[]>((resolve, reject) => {
          const opening = indexedDB.open(name);
          opening.onerror = () => {
            reject(new Error(`Could not open ${name}`));
          };
          opening.onsuccess = () => {
            const database = opening.result;
            const reading = database
              .transaction(`${name}_files`)
              .objectStore(`${name}_files`)
              .getAll();
            reading.onsuccess = () => {
              const files = reading.result.filter((value) => value instanceof Uint8Array);
              resolve(files.map((file) => new TextDecoder().decode(file)));
              database.close();
            };
          };
        });
      const names = (await indexedDB.databases()).map((database) => database.name ?? "");
      const accountStores = names.filter((name) => name.startsWith("kzkt-workspace-"));
      return (await Promise.all(accountStores.map(readValues))).flat();
    });

    expect(stored.length).toBeGreaterThan(0);
    for (const file of stored) {
      expect(file.startsWith("\0KZKTE")).toBe(true);
      for (const nodeName of nodeNames) expect(file).not.toContain(nodeName);
    }
  });
});

/** The replica count of the Payments node, as the board holds it. */
const paymentsReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(
    () =>
      window.designStore?.getState().design.nodes.find((node) => node.label === "Payments")
        ?.replicas,
  );

/**
 * A84: LightningFS saves its file index 500 ms after the last write. A page that went before then
 * lost the index, and every file written since the last save with it. A file that already existed
 * keeps its place in the index, so an edit survives. A commit writes new files, its objects, and
 * those are the ones that go: the branch then points at a commit the repository does not hold.
 *
 * The page leaves for a blank page, not through a reload. A reload keeps the old page alive until
 * the new one arrives, and the dev server takes longer than 500 ms to answer, so a reload here
 * never hit the window. A blank page ends the old one at once, the way a closed tab does.
 */
test.describe("a page that leaves at once after a commit", () => {
  test("opens the design with the commit next time", async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    try {
      const seeded = await seedDesign(page, DESIGN_FILES.checkoutSync);
      const before = await paymentsReplicas(page);
      await page.evaluate(() => {
        const store = window.designStore;
        const payments = store?.getState().design.nodes.find((node) => node.label === "Payments");
        if (!store || !payments) throw new Error("No node is labelled Payments");
        store
          .getState()
          .dispatch(
            { op: "setReplicas", nodeId: payments.id, replicas: payments.replicas + 2 },
            "scale",
          );
      });
      await page.getByRole("button", { name: /^Uncommitted — main$/ }).click();
      await page.getByRole("textbox", { name: "Commit message" }).fill("Two more Payments");
      await page.getByRole("button", { name: "Commit on main" }).click();
      await expect(
        page.getByRole("button", { name: /^Only on this device — main$/ }),
      ).toBeVisible();
      await page.goto("about:blank");
      await page.goto(seeded.address);
      await waitForBoard(page);

      expect(new URL(page.url()).pathname).toBe(seeded.address);
      await expect(page.getByText("No branch main")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Only on this device — main$/ }),
      ).toBeVisible();
      expect(await paymentsReplicas(page)).toBe((before ?? 0) + 2);
    } finally {
      await emptyWorkspace(page);
      await page.context().close();
    }
  });
});
