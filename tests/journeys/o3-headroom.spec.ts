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

  await expect(traffic).toContainText("Headroom 2.5×");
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

test("O3.4: the inspector says the headroom of a service with no click, and says it again after an edit", async ({
  page,
}) => {
  await selectNode(page, "Checkout API");
  const headroom = page.getByRole("button", { name: /^If traffic grows: / });
  await expect(headroom).toContainText("2.5×");

  await page.evaluate(() => {
    const store = window.designStore?.getState();
    const node = store?.design.nodes.find((candidate) => candidate.label === "Checkout API");
    if (!store || !node) throw new Error("the design should hold Checkout API");
    store.dispatch({ op: "setReplicas", nodeId: node.id, replicas: 12 }, "spread wide");
  });

  await expect(headroom).toContainText("no limit up to 16×");
  await expect(headroom).toHaveAccessibleName("If traffic grows: no limit up to 16×");
  await expect(headroom).not.toContainText("2.5×");
});

test("O3.4: once the header is compact, the factor stays in Resilience under it", async ({
  page,
}) => {
  await selectNode(page, "Checkout API");
  const headroom = page.getByRole("button", { name: /^If traffic grows: / });
  await expect(headroom).toContainText("2.5×");

  await page.locator("[data-slot=sidebar-content]").evaluate((scroller) => {
    scroller.scrollTop = 80;
  });

  // The compact header keeps the status, the p99 and the errors. Headroom is not one of them.
  const header = page.getByRole("region", { name: "Checkout API, now" });
  await expect(header.getByText("p99", { exact: true })).toBeVisible();
  await expect(header.getByRole("button", { name: /^(Headroom|If traffic grows)/ })).toHaveCount(0);
  await expect(headroom).toContainText("2.5×");
});
