import { expect } from "@playwright/test";

import { test } from "./journey-test";
import { emptyWorkspace, expectEmptyWorkspace, isWritePending, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D5 of `docs/reference/JOURNEYS.md`: the fix that a warning proposes, on the starter of the
 * scenario "The checkout that retries itself down", which fires `retry.without-timeout` with
 * nothing broken by hand. A visitor can open it with no account, so the suite needs no sign-in.
 */
const SCENARIO = "/scenarios/checkout.fan-out";
const ISSUE_TITLE = "Retries with no timeout";

test.describe("a visitor with a warning", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();
    await waitForBoard(page);
    await expect(page.getByText(ISSUE_TITLE).first()).toBeVisible();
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
    await expect(page.getByRole("dialog", { name: ISSUE_TITLE })).toBeVisible();
  };

  test("D5.2: the fix is one step, and one undo reverts it", async ({ page }) => {
    // A new design from the scenario's starter, so nothing grades it.
    await expect(page).toHaveURL(/\/designs\/local\/public\/[a-z0-9-]+$/);
    await expect(page.getByText("Objectives")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Submit", exact: true })).toHaveCount(0);
    const edgesBefore = await edgesOfTheDesign(page);

    await openFixPreview(page);
    await page.getByRole("button", { name: /^Apply (fix|anyway)$/ }).click();

    // The exact title, because the message of the fix names what it clears.
    await expect(page.getByText(ISSUE_TITLE, { exact: true })).toHaveCount(0);
    expect(await edgesOfTheDesign(page)).not.toBe(edgesBefore);

    await page.evaluate(() => {
      window.designStore?.getState().undo();
    });

    await expect(page.getByText(ISSUE_TITLE).first()).toBeVisible();
    expect(await edgesOfTheDesign(page)).toBe(edgesBefore);
  });

  /** Tab from where the focus is, until it is on a button with this name. */
  const tabTo = async (page: Page, name: RegExp, pressesLeft = 12): Promise<void> => {
    if (pressesLeft === 0) throw new Error(`Tab reaches no button named ${String(name)}`);
    await page.keyboard.press("Tab");
    const target = page.getByRole("button", { name }).first();
    if (await target.evaluate((button) => button === document.activeElement)) return;
    await tabTo(page, name, pressesLeft - 1);
  };

  // With the keyboard only. The design keeps no reason yet, which the story also asks for.
  test("D5.3: a warning that I ignore on one call stops for it, also after a reload", async ({
    page,
  }) => {
    // The trigger shows as the keyboard comes to it.
    await page.getByRole("button", { name: /^Ignore retries with no timeout$/i }).focus();
    await page.keyboard.press("Enter");
    // The first entry of the menu opens the calls in the list.
    await expect(page.getByRole("menuitem", { name: "Choose single calls" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^2 calls:/ })).toBeFocused();

    await tabTo(page, /^Ignore retries with no timeout at /i);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Ignore for this call" })).toBeFocused();
    await page.keyboard.press("Enter");

    // The focus is on the panel's tab, which the press leaves on the screen.
    await expect(page.getByRole("tab", { name: /^Issues/ })).toBeFocused();
    await expect(page.getByRole("button", { name: /^Ignored \(1\)/ })).toBeVisible();

    await expect.poll(() => isWritePending(page)).toBe(false);
    await page.reload();
    await waitForBoard(page);

    await page.getByRole("button", { name: /^Ignored \(1\)/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("this call")).toBeVisible();
    await page.getByRole("button", { name: /^Stop ignoring retries/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /^Ignored \(/ })).toHaveCount(0);
  });
});
