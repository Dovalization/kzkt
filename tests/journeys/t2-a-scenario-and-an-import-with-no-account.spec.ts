import { expect, test } from "@playwright/test";

import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A scenario and an import with no account. A visitor's attempt and import go to the store this
 * browser shares, as a visitor's design does (ADR-047).
 */

const SCENARIO = "/scenarios/checkout.fan-out";
const SCENARIO_TITLE = "The checkout that retries itself down";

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

/** Whether the page would ask before it goes, which it does while a write is pending. */
const isWritePending = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

const importDesignFile = async (page: Page): Promise<void> => {
  await page.goto("/designs/import");
  await page.getByRole("tab", { name: /Design file/ }).click();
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
    await page
      .getByRole("listitem")
      .filter({ hasText: SCENARIO_TITLE })
      .getByRole("link", { name: "Open the scenario" })
      .click();
    await expect(page).toHaveURL(SCENARIO);
    await waitForBoard(page);
    await expect(page.getByText("Issues are hidden in a scenario")).toBeVisible();
    await expect(page.getByRole("button", { name: /open Issues/i })).toHaveCount(0);
  });

  test("a scenario with no starter offers only the scenario, on its row and on its page", async ({
    page,
  }) => {
    await page.goto("/scenarios");
    const row = page.getByRole("listitem").filter({ hasText: "The room nobody leaves" });
    await expect(row.getByRole("link", { name: "Open the scenario" })).toHaveCount(1);
    await expect(row.getByRole("link", { name: "Open as a design" })).toHaveCount(0);

    await page.goto("/scenarios/collab.live-room");
    await waitForBoard(page);
    await expect(page.getByRole("link", { name: "New design from this starter" })).toHaveCount(0);
  });

  test("a scenario row shows the system it opens with", async ({ page }) => {
    await page.goto("/");
    const checkoutRow = page
      .getByRole("listitem")
      .filter({ hasText: "The checkout that retries itself down" });
    await expect(checkoutRow.getByText(/^\d+ nodes$/)).toBeVisible();

    const roomRow = page.getByRole("listitem").filter({ hasText: "The room nobody leaves" });
    await expect(
      roomRow.getByText("Starts with only the client: you build the rest."),
    ).toBeVisible();
  });

  test("keeps an attempt across a reload once it is written, and another tab opens it", async ({
    page,
    context,
  }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    const before = (await firstNodeReplicas(page)) ?? 0;

    await addReplicas(page, 2);
    expect(await isWritePending(page)).toBe(true);
    await expect.poll(() => isWritePending(page)).toBe(false);
    await page.reload();
    await waitForBoard(page);
    expect(await firstNodeReplicas(page)).toBe(before + 2);

    const other = await context.newPage();
    await other.goto(SCENARIO);
    await waitForBoard(other);
    await expect.poll(() => firstNodeReplicas(other)).toBe(before + 2);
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

  test("opens the starter as a new design, with findings and no objectives", async ({ page }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();

    await expect(page).toHaveURL(/\/designs\/local\/public\/[a-z]+-[a-z]+$/);
    await waitForBoard(page);
    const description = await page.evaluate(
      () => window.designStore?.getState().design.meta?.description,
    );
    expect(description).toBe(SCENARIO_TITLE);
    await expect(page.getByText("Retries with no timeout").first()).toBeVisible();
    await expect(page.getByText("Objectives")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Submit", exact: true })).toHaveCount(0);
  });

  test("imports a design file into the shared store, named by its title", async ({ page }) => {
    await importDesignFile(page);

    await expect(page).toHaveURL("/designs/local/public/checkout-synchronous-payment");
    await waitForBoard(page);
  });
});
