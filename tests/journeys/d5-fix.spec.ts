import { expect, test } from "@playwright/test";

import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D5 of `docs/reference/JOURNEYS.md`: the fix that a warning proposes, on the starter of the
 * scenario "The checkout that retries itself down", which fires `retry.without-timeout` with
 * nothing broken by hand. A visitor can open it with no account, so the suite needs no sign-in.
 */
const SCENARIO = "/scenarios/checkout.fan-out";
const FINDING_TITLE = "Retries with no timeout";

test.describe("a visitor with a warning", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
    await expect(page.getByText(FINDING_TITLE).first()).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  const edgesOfTheDesign = (page: Page): Promise<string | undefined> =>
    page.evaluate(() => JSON.stringify(window.designStore?.getState().design.edges));

  // From the keyboard: the one row sits under the dev build's indicator, which takes a click.
  const openFixPreview = async (page: Page): Promise<void> => {
    await page.getByRole("button", { name: /^Preview fix for retries with no timeout/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: FINDING_TITLE })).toBeVisible();
  };

  test("D5.2: the fix is one step, and one undo reverts it", async ({ page }) => {
    // A new design from the scenario's starter, so nothing grades it.
    await expect(page).toHaveURL(/\/designs\/local\/public\/[a-z]+-[a-z]+$/);
    await expect(page.getByText("Objectives")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Submit", exact: true })).toHaveCount(0);
    const edgesBefore = await edgesOfTheDesign(page);

    await openFixPreview(page);
    await page.getByRole("button", { name: /^Apply (fix|anyway)$/ }).click();

    // The exact title, because the message of the fix names what it clears.
    await expect(page.getByText(FINDING_TITLE, { exact: true })).toHaveCount(0);
    expect(await edgesOfTheDesign(page)).not.toBe(edgesBefore);

    await page.evaluate(() => {
      window.designStore?.getState().undo();
    });

    await expect(page.getByText(FINDING_TITLE).first()).toBeVisible();
    expect(await edgesOfTheDesign(page)).toBe(edgesBefore);
  });
});
