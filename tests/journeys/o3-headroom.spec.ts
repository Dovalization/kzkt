import { expect, test } from "@playwright/test";

import { openTrafficDetails, openTrafficPanel, selectNode } from "./board";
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
  const traffic = await openTrafficDetails(page);
  await traffic.getByRole("button", { name: "What breaks first?" }).click();

  await expect(traffic).toContainText("Holds to");
  await expect(traffic).toContainText("gives way at 2.5×");
  const firstToGiveWay = traffic.getByText("Checkout API").first();
  await expect(firstToGiveWay).toBeVisible();
  await expect(traffic).toContainText("exhausts its thread pool");
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.interactionStore?.getState().setTrafficFactor(2.5));
  await selectNode(page, "Checkout API");

  await page.getByRole("button", { name: "Formula for utilisation" }).click();
  const formula = page.getByRole("dialog", { name: "Formula", exact: true });
  const origin = formula.getByText("Where it came from", { exact: true });
  await expect(origin).toBeVisible();
  const originSection = origin.locator("xpath=..");
  // 2.5k rps at 2.5×, split 70% and 30% between the two request types.
  await expect(originSection).toContainText("Order status 1.8k rps");
  await expect(originSection).toContainText("Checkout 750 rps");
});
