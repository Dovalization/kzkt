import { expect, test } from "@playwright/test";

import { selectEdge, selectNode } from "./board";
import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

/**
 * After an action, the focus is on a control beside what the action changed, so that the next Tab
 * goes on from there. The starter of "The checkout that retries itself down" has an issue, so the
 * Issues panel has a mark that can hold the focus from before.
 */
test.describe("the focus after an action", () => {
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

  test("a change of component gives it to the ⋯ menu, and not to an issue's ⓘ that had it before", async ({
    page,
  }) => {
    const issueMark = page.getByRole("button", { name: "Why retries with no timeout" });
    await issueMark.click();
    await page.keyboard.press("Escape");
    await expect(issueMark).toBeFocused();

    // The board's right-click menu opens the palette this way. The board takes no focus.
    await selectNode(page, "Checkout API");
    await page.evaluate(() => {
      const checkoutApi = window.designStore
        ?.getState()
        .design.nodes.find((node) => node.label === "Checkout API");
      if (checkoutApi) window.interactionStore?.getState().openPaletteToChange(checkoutApi.id);
    });
    const palette = page.getByRole("dialog", { name: "Change Checkout API to…" });
    await palette.getByRole("option", { name: "Worker", exact: true }).click();

    await expect(palette).toBeHidden();
    await expect(page.getByRole("button", { name: "More actions" })).toBeFocused();
    await expect(page.locator("[data-slot=popover-content]")).toHaveCount(0);
  });

  test("Add owner opens with the field ready, and keeps what is typed", async ({ page }) => {
    await selectNode(page, "Checkout API");

    await page.getByRole("button", { name: "Add owner" }).click();
    await page.keyboard.type("payments-team");
    await page.keyboard.press("Enter");

    const owners = await page.evaluate(
      () =>
        window.designStore?.getState().design.nodes.find((node) => node.label === "Checkout API")
          ?.owners,
    );
    expect(owners).toEqual(["payments-team"]);
  });

  const INSPECTOR = '[data-slot="sidebar-container"]';

  for (const key of ["Enter", "Escape"]) {
    test(`${key} in a node's name gives the focus back to the name`, async ({ page }) => {
      await selectNode(page, "Checkout API");
      const inspector = page.locator(INSPECTOR);

      await inspector.getByRole("button", { name: "Checkout API", exact: true }).click();
      const field = inspector.getByRole("textbox", { name: "Name" });
      await expect(field).toBeFocused();
      await field.fill("Checkout API v2");
      await page.keyboard.press(key);

      const name = key === "Enter" ? "Checkout API v2" : "Checkout API";
      await expect(inspector.getByRole("button", { name, exact: true })).toBeFocused();
    });
  }

  test("Enter in an edge's label gives the focus back to the label", async ({ page }) => {
    await selectEdge(page, "orders-records");
    const inspector = page.locator(INSPECTOR);

    await inspector.getByRole("button", { name: "fetch line items", exact: true }).click();
    const field = inspector.getByRole("textbox", { name: "Label" });
    await expect(field).toBeFocused();
    await field.fill("fetch line items and prices");
    await page.keyboard.press("Enter");

    await expect(
      inspector.getByRole("button", { name: "fetch line items and prices", exact: true }),
    ).toBeFocused();
  });
});
