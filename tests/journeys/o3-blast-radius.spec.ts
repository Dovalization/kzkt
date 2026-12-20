import { expect, test } from "@playwright/test";

import { selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

/**
 * O3.3 of `docs/reference/JOURNEYS.md`: the inspector says what breaks if a service stops, with no
 * click. On the synchronous checkout of the product audit, Orders is the store that Checkout API
 * writes to, so stopping it takes its callers with it.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test("O3.3: the inspector says what breaks if a service stops, with no click", async ({ page }) => {
  await selectNode(page, "Orders");

  const section = page.locator("section", { hasText: "If this dies" });
  await expect(section.getByRole("heading", { name: "Takes with it" })).toBeVisible();
  await expect(section).toContainText("Checkout API");
  await expect(page.getByRole("button", { name: /what breaks/i })).toHaveCount(0);
});

test("O3.3: a move keeps the answer, and a change to the design asks again", async ({ page }) => {
  await selectNode(page, "Orders");
  const section = page.locator("section", { hasText: "If this dies" });
  await expect(section.getByRole("heading", { name: "Takes with it" })).toBeVisible();

  await page.evaluate(() => {
    const store = window.designStore?.getState();
    const node = store?.design.nodes.find((candidate) => candidate.label === "Orders");
    if (!store || !node) throw new Error("the design should hold Orders");
    store.dispatch({ op: "move", nodeId: node.id, to: { x: 640, y: 360 } }, "move");
  });
  await expect(section.getByRole("heading", { name: "Takes with it" })).toBeVisible();
  await expect(section.getByText("Checking what breaks…")).toHaveCount(0);

  await page.evaluate(() => {
    const store = window.designStore?.getState();
    const node = store?.design.nodes.find((candidate) => candidate.label === "Orders");
    if (!store || !node) throw new Error("the design should hold Orders");
    store.dispatch({ op: "setReplicas", nodeId: node.id, replicas: 3 }, "replicas");
  });
  await expect(section.getByRole("heading", { name: "Takes with it" })).toBeVisible();
  await expect(section).toContainText("Checkout API");
});
