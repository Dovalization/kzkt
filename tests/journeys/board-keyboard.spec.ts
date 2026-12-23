import { expect, test } from "@playwright/test";

import { selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * The board's menu from a keyboard. The board is drawn in Pixi and takes no focus, so the menu key
 * and Shift+F10 open the menu that a right-click opens, and Escape gives the focus back.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const nodeCount = (page: Page): Promise<number | undefined> =>
  page.evaluate(() => window.designStore?.getState().design.nodes.length);

test("a keyboard duplicates a node from the board's menu", async ({ page }) => {
  const menu = page.getByRole("menu");
  const before = (await nodeCount(page)) ?? 0;
  await selectNode(page, "Orders");

  await page.keyboard.press("Shift+F10");
  const duplicate = menu.getByRole("menuitem", { name: "Duplicate" });
  await expect(duplicate).toBeVisible();
  // "Change component…" comes first for one node, so Duplicate is the second item.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(duplicate).toBeFocused();
  await page.keyboard.press("Enter");

  await expect.poll(() => nodeCount(page)).toBe(before + 1);
});

test("with nothing selected it offers Select all, and Escape gives the focus back", async ({
  page,
}) => {
  const menu = page.getByRole("menu");
  const before = (await nodeCount(page)) ?? 0;
  const frameButton = page.getByRole("button", { name: "Frame the whole design" });

  await frameButton.focus();
  await page.keyboard.press("ContextMenu");
  await expect(menu.getByRole("menuitem", { name: "Select all" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(frameButton).toBeFocused();

  // Select all, then the same key again, reaches every node with no pointer.
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await page.keyboard.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect.poll(() => nodeCount(page)).toBe(before * 2);
});

test("the menu's keys duplicate and select all with no menu open", async ({ page }) => {
  const before = (await nodeCount(page)) ?? 0;
  await selectNode(page, "Orders");

  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(() => nodeCount(page)).toBe(before + 1);

  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(() => nodeCount(page)).toBe((before + 1) * 2);
});
