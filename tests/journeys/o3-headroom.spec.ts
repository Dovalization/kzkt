import { expect, test } from "@playwright/test";

import { openTrafficPanel, selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

/**
 * O3 of `docs/reference/JOURNEYS.md`: headroom, on the synchronous checkout of the product audit.
 * Its workload is 1,000 rps, 30% checkout writes and 70% order status reads, and every request
 * passes through the checkout API, which is the first node to give way.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test("O3.2: the board names the first node to saturate, and the request types behind its load", async ({
  page,
}) => {
  await openTrafficPanel(page);
  const traffic = page.getByRole("dialog", { name: "Traffic" });
  await traffic.getByRole("button", { name: "What breaks first?" }).click();

  await expect(traffic).toContainText("Holds to");
  await expect(traffic).toContainText("gives way at 2.5×");
  const firstToGiveWay = traffic.getByText("Checkout API").first();
  await expect(firstToGiveWay).toBeVisible();
  await expect(traffic).toContainText("exhausts its thread pool");
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.interactionStore?.getState().setTrafficFactor(2.5));
  await selectNode(page, "Checkout API");

  const origin = page.getByText("WHERE IT CAME FROM", { exact: false });
  await expect(origin).toBeVisible();
  const originSection = origin.locator("xpath=..");
  await expect(originSection).toContainText("Order status");
  await expect(originSection).toContainText("70%");
  await expect(originSection).toContainText("Checkout");
  await expect(originSection).toContainText("30%");
});
