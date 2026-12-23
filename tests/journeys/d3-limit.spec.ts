import { expect, test } from "@playwright/test";

import { openTrafficDetails, openTrafficPanel, selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D3 of `docs/reference/JOURNEYS.md`: where the option saturates first, and why, on the synchronous
 * checkout of the product audit.
 *
 * Each test seeds its own copy, and the workspace is emptied after each test. There are no `test.fail`
 * markers: §6 of `docs/reference/JOURNEYS.md` is the only record of a story that fails today.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

/** The multiple of the traffic in a pin of the headroom, from its name. */
const breakingPointNames = (page: Page): Promise<string[]> =>
  page
    .getByRole("button", { name: /^[\d.]+×, where / })
    .evaluateAll((ticks) =>
      ticks.map((tick) => tick.getAttribute("aria-label") ?? tick.getAttribute("title") ?? ""),
    );

const waitForHeadroom = async (page: Page): Promise<void> => {
  await openTrafficPanel(page);
  await openTrafficDetails(page);
  await expect(page.getByRole("button", { name: /^[\d.]+×, where / }).first()).toBeVisible();
};

test("D3.1: the board names the nodes that give way, and the multiple of the traffic", async ({
  page,
}) => {
  await waitForHeadroom(page);

  const names = await breakingPointNames(page);
  const details = page.getByRole("dialog", { name: "Traffic details" });
  // The nodes that never give way are one line until it is opened.
  await details.getByRole("button", { name: /no limit up to/ }).click();
  const panelText = await details.innerText();

  expect(names[0]).toMatch(/^[\d.]+×, where \S/);
  ["Checkout API", "Payments", "Orders"].forEach((label) => {
    expect(panelText).toContain(label);
  });
});

test("D3.3: the header gives the median as well as the tail", async ({ page }) => {
  // Below 1,352 px the bar drops the class name, which is what the last check reads.
  await page.setViewportSize({ width: 1600, height: 900 });
  const header = page.locator("header.traffic-bar");

  await expect(header.getByText(/^p99 /)).toBeVisible();
  await expect(header.getByText(/^p50 /)).toBeVisible({ timeout: 3_000 });
  // Checkout and order status: two types, so the header names the one it shows.
  await expect(header.locator('[data-reading="slowest-class"]')).toBeVisible();
});

test("D3.4: a node shows the calculation behind its figures", async ({ page }) => {
  await selectNode(page, "Payments");

  await page
    .getByRole("button", { name: /^Formula for / })
    .first()
    .click();
  const formula = page.getByRole("dialog", { name: "Formula", exact: true });
  const lines = formula.locator("[data-slot=formula-block] p");
  await expect(lines.nth(0)).toBeVisible();
  await expect(lines.nth(1)).toContainText(" = ");
});
