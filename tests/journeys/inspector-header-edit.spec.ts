import { expect, test } from "@playwright/test";

import { selectEdge, selectNode } from "./board";
import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * The header keeps its form while something in it is edited. A scroll in the middle of an edit
 * used to change it to its compact form, and the new field selected the whole text.
 */
test.describe("an edit in the header", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
    await page.goto("/scenarios/checkout.fan-out");
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  const INSPECTOR = '[data-slot="sidebar-container"]';

  /** Records each change of the header's form from now on: "compact" or "whole". */
  const recordHeaderForms = (page: Page) =>
    page.evaluate((inspectorSelector) => {
      const forms: string[] = [];
      Object.assign(window, { headerForms: forms });
      new MutationObserver((records) => {
        for (const record of records) {
          const section = record.target as HTMLElement;
          forms.push(section.hasAttribute("data-compact") ? "compact" : "whole");
        }
      }).observe(document.querySelector(inspectorSelector) ?? document.body, {
        attributeFilter: ["data-compact"],
        subtree: true,
      });
    }, INSPECTOR);
  const readHeaderForms = (page: Page) =>
    page.evaluate(() => (window as unknown as { headerForms: string[] }).headerForms);

  // Each key at a person's pace, over more than three seconds.
  const KEY_DELAY_MS = 220;

  /** A wheel over the settings, in the middle of an edit. */
  const scrollTheInspector = async (page: Page) => {
    const box = await page.locator(`${INSPECTOR} [data-slot="sidebar-content"]`).boundingBox();
    if (!box) throw new Error("the inspector should be open");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 40);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(500);
  };

  test("a name typed key by key keeps every key, and the header keeps its form", async ({
    page,
  }) => {
    await selectNode(page, "Checkout API");
    await page.waitForTimeout(1500);
    await recordHeaderForms(page);
    const inspector = page.locator(INSPECTOR);

    await inspector.getByRole("button", { name: "Checkout API", exact: true }).click();
    const field = inspector.getByRole("textbox", { name: "Name" });
    await expect(field).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type(" for", { delay: KEY_DELAY_MS });
    await scrollTheInspector(page);
    await page.keyboard.type(" orders", { delay: KEY_DELAY_MS });

    await expect(field).toHaveValue("Checkout API for orders");
    expect(await readHeaderForms(page)).toEqual([]);
  });

  test("an owner typed key by key keeps every key, and the header keeps its form", async ({
    page,
  }) => {
    await selectNode(page, "Checkout API");
    await page.waitForTimeout(1500);
    await recordHeaderForms(page);

    await page.getByRole("button", { name: "Add owner" }).click();
    await page.keyboard.type("payments", { delay: KEY_DELAY_MS });
    await scrollTheInspector(page);
    await page.keyboard.type("-team", { delay: KEY_DELAY_MS });
    await page.keyboard.press("Enter");

    const owners = await page.evaluate(
      () =>
        window.designStore?.getState().design.nodes.find((node) => node.label === "Checkout API")
          ?.owners,
    );
    expect(owners).toEqual(["payments-team"]);
    expect(await readHeaderForms(page)).toEqual([]);
  });

  test("an edge's label typed key by key keeps every key, and the header keeps its form", async ({
    page,
  }) => {
    await selectEdge(page, "orders-records");
    await page.waitForTimeout(1500);
    await recordHeaderForms(page);
    const inspector = page.locator(INSPECTOR);

    await inspector.getByRole("button", { name: "fetch line items", exact: true }).click();
    const field = inspector.getByRole("textbox", { name: "Label" });
    await expect(field).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type(" and their", { delay: KEY_DELAY_MS });
    await scrollTheInspector(page);
    await page.keyboard.type(" prices", { delay: KEY_DELAY_MS });

    await expect(field).toHaveValue("fetch line items and their prices");
    expect(await readHeaderForms(page)).toEqual([]);
  });

  test("an open ⋯ menu stays open through a scroll, and the header keeps its form", async ({
    page,
  }) => {
    await selectNode(page, "Checkout API");
    await page.waitForTimeout(1500);
    await recordHeaderForms(page);

    await page.getByRole("button", { name: "More actions" }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await scrollTheInspector(page);

    await expect(menu).toBeVisible();
    expect(await readHeaderForms(page)).toEqual([]);
  });
});
