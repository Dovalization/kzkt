import { expect, test } from "@playwright/test";

import { selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * O8 of `docs/reference/JOURNEYS.md`: the last incident, on the synchronous checkout of the product
 * audit. The incident is a slow payment provider, and the fix is the figures that it had before.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const SERVICE_TIME_P50_FIELD = 3;
const SERVICE_TIME_P99_FIELD = 4;

const setServiceTimes = async (page: Page, p50Ms: number, p99Ms: number): Promise<void> => {
  const fields = page.getByRole("spinbutton");
  await fields.nth(SERVICE_TIME_P50_FIELD).fill(String(p50Ms));
  await fields.nth(SERVICE_TIME_P99_FIELD).fill(String(p99Ms));
  await fields.nth(SERVICE_TIME_P99_FIELD).press("Tab");
};

const readHeaderP99 = async (page: Page): Promise<string> => {
  const header = await page.locator("header.traffic-bar").innerText();
  const match = /p99\s+(\S+)/.exec(header);
  if (!match?.[1]) throw new Error(`No p99 in the header: ${header}`);
  return match[1];
};

test("O8.3: applying the fix on the board makes the incident go away at the same traffic", async ({
  page,
}) => {
  const p99Before = await readHeaderP99(page);

  await selectNode(page, "Payment provider");
  await setServiceTimes(page, 3_000, 6_000);
  await expect.poll(() => readHeaderP99(page), { timeout: 5_000 }).not.toBe(p99Before);
  const p99During = await readHeaderP99(page);
  expect(p99During).toMatch(/s$/);
  expect(p99During).not.toMatch(/ms$/);

  await setServiceTimes(page, 300, 1_200);
  await expect.poll(() => readHeaderP99(page), { timeout: 5_000 }).toBe(p99Before);
});
