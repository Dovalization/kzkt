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
});
