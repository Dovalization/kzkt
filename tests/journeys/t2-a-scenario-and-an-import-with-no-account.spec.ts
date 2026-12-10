import { expect, test } from "@playwright/test";

import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A scenario and an import with no account (ADR-046, Phase 71). A visitor's attempt and a
 * visitor's import are kept in the tab, as a visitor's design is.
 */

const SCENARIO = "/scenarios/checkout.fan-out";
const SCENARIO_TITLE = "The checkout that retries itself down";
const FULL_TAB = "This tab has no room left to keep the design. Download it to keep a copy.";

const firstNodeReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(() => window.designStore?.getState().design.nodes[0]?.replicas);

const addReplicas = (page: Page, count: number): Promise<void> =>
  page.evaluate((extra) => {
    const store = window.designStore;
    const node = store?.getState().design.nodes[0];
    if (!store || !node) throw new Error("The design has no node");
    store
      .getState()
      .dispatch({ op: "setReplicas", nodeId: node.id, replicas: node.replicas + extra }, "scale");
  }, count);

const importDesignFile = async (page: Page): Promise<void> => {
  await page.goto("/designs/import");
  await page.getByRole("radio", { name: /Design file/ }).click();
  await page.locator('input[type="file"]').setInputFiles(DESIGN_FILES.checkoutSync);
  await page.getByRole("button", { name: /save and open/i }).click();
};

test.describe("a visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("opens a scenario from the menu", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /^Scenarios/ }).click();
    await expect(page).toHaveURL("/scenarios");
    await page.getByRole("link", { name: SCENARIO_TITLE }).click();
    await expect(page).toHaveURL(SCENARIO);
    await waitForBoard(page);
    await expect(page.getByText("Issues are hidden in a scenario")).toBeVisible();
  });

  test("keeps an attempt across a reload, and a new tab gets the starter", async ({
    page,
    context,
  }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    const before = (await firstNodeReplicas(page)) ?? 0;

    await addReplicas(page, 2);
    await page.reload();
    await waitForBoard(page);
    expect(await firstNodeReplicas(page)).toBe(before + 2);

    const other = await context.newPage();
    await other.goto(SCENARIO);
    await waitForBoard(other);
    expect(await firstNodeReplicas(other)).toBe(before);
    await other.close();
  });

  test("submits an attempt, and the findings show", async ({ page }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await expect(page.getByText("Retries with no timeout")).toHaveCount(0);

    await page
      .getByRole("button", { name: new RegExp(`^${SCENARIO_TITLE}`), expanded: false })
      .click();
    await page.getByRole("button", { name: "Submit", exact: true }).click();

    await expect(page.getByText("Retries with no timeout").first()).toBeVisible();
  });

  test("opens the example as a new design, with findings and no objectives", async ({ page }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this example" }).click();

    await expect(page).toHaveURL("/designs/unsaved/the-checkout-that-retries-itself-down");
    await waitForBoard(page);
    await expect(page.getByText("Retries with no timeout").first()).toBeVisible();
    await expect(page.getByText("Objectives")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Submit", exact: true })).toHaveCount(0);
  });

  test("imports a design file into the tab, named by its title", async ({ page }) => {
    await importDesignFile(page);

    await expect(page).toHaveURL("/designs/unsaved/checkout-synchronous-payment");
    await waitForBoard(page);
    await expect(page.getByText("This tab only")).toBeVisible();
  });

  test("reads why a full tab refused an import, and stays on the form", async ({ page }) => {
    await page.goto("/designs/import");
    await page.evaluate(() => {
      // Halves the block on each refusal, so the tab ends with no room for even one character.
      const fill = (index: number, size: number): void => {
        if (size < 1) return;
        try {
          sessionStorage.setItem(`filler-${index.toString()}`, "x".repeat(size));
          fill(index + 1, size);
        } catch {
          fill(index, Math.floor(size / 2));
        }
      };
      fill(0, 512 * 1024);
    });

    await page.getByRole("radio", { name: /Design file/ }).click();
    await page.locator('input[type="file"]').setInputFiles(DESIGN_FILES.checkoutSync);
    await page.getByRole("button", { name: /save and open/i }).click();

    await expect(page.getByText(FULL_TAB)).toBeVisible();
    await expect(page).toHaveURL("/designs/import");
  });
});
