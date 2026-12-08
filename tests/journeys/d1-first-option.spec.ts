import { expect, test } from "@playwright/test";

import { emptyWorkspace, expectEmptyWorkspace, newDesign } from "./workspace";

/**
 * D1 of `docs/reference/JOURNEYS.md`: the first option, from nothing to a design that runs.
 *
 * Each test makes its own design, so each starts from an empty workspace and leaves one. A story
 * that the audit found failing is marked with `test.fail` and the observation behind it, so the
 * suite passes today and says so the day the story holds.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test("D1.2: a new design has a client and a workload before anything is set", async ({ page }) => {
  await newDesign(page, "Journey D1.2");

  const components = await page.evaluate(() =>
    window.designStore?.getState().design.nodes.map((node) => node.component),
  );
  const workloadRps = await page.evaluate(() => window.designStore?.getState().workload.rps);

  expect(components).toEqual(["traffic.client"]);
  expect(workloadRps).toBeGreaterThan(0);
});

test("D1.3: the palette finds a component by the name of a product", async ({ page }) => {
  await newDesign(page, "Journey D1.3");

  await page.locator(".board canvas").click({ button: "right", position: { x: 200, y: 200 } });
  await page.getByRole("menuitem", { name: "Add node" }).click();
  await page.getByPlaceholder(/^Search/).fill("Postgres");

  await expect(page.getByRole("option").first()).toBeVisible({ timeout: 3_000 });
  await expect(page.getByRole("option", { name: "SQL Store" })).toContainText("PostgreSQL");
});
