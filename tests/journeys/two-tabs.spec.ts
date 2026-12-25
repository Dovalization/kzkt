import { expect } from "@playwright/test";

import { test } from "./journey-test";
import {
  closeFirstOpenDialog,
  DESIGN_FILES,
  emptyWorkspace,
  expectEmptyWorkspace,
  isWritePending,
  locationDialog,
  openElsewhere,
  seedDesign,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A design is open in one tab at a time. The first tab notices nothing, and the second one opens the
 * design when the first lets go of it, with its last edit.
 */

const nameFirstNode = (page: Page, label: string): Promise<void> =>
  page.evaluate((name) => {
    const store = window.designStore;
    const node = store?.getState().design.nodes[0];
    if (!store || !node) throw new Error("The design has no node");
    store.getState().dispatch({ op: "setNodeLabel", nodeId: node.id, label: name }, "named it");
  }, label);

const firstNodeName = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.designStore?.getState().design.nodes[0]?.label);

/** Headless tabs are all in front, and in a window one tab is. */
const setInFront = (page: Page, isInFront: boolean): Promise<void> =>
  page.evaluate((isVisible) => {
    const value = isVisible ? "visible" : "hidden";
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, isInFront);

test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test("a design opens in the second tab when the first one leaves it, with the last edit", async ({
  page,
  context,
}) => {
  const { address } = await seedDesign(page, DESIGN_FILES.checkoutSync);
  const second = await context.newPage();
  await second.goto(address);
  await expect(openElsewhere(second)).toBeVisible();
  expect(await second.evaluate(() => window.designStore === undefined)).toBe(true);

  // The edit is made in the same moment in which the tab goes to another page.
  await nameFirstNode(page, "The last edit");
  await page.getByRole("banner").getByRole("link").first().click();
  await waitForBoard(second);
  expect(await firstNodeName(second)).toBe("The last edit");

  // Back in the first tab, which now is the second one.
  await page.goBack();
  await expect(openElsewhere(page)).toBeVisible();
  await nameFirstNode(second, "From the other tab");
  await expect.poll(() => isWritePending(second)).toBe(false);
  await second.close();
  await waitForBoard(page);
  await expect.poll(() => firstNodeName(page)).toBe("From the other tab");
});

test("a reload of the first tab keeps its design, and a tab in the background gets it after that", async ({
  page,
  context,
}) => {
  const { address } = await seedDesign(page, DESIGN_FILES.checkoutSync);
  const second = await context.newPage();
  await second.goto(address);
  await expect(openElsewhere(second)).toBeVisible();
  await setInFront(second, false);

  await page.reload();
  await waitForBoard(page);
  await expect(openElsewhere(second)).toBeVisible();

  await page.goto("about:blank");
  await expect(openElsewhere(second)).toBeVisible();
  await setInFront(second, true);
  await waitForBoard(second);
  await second.close();
});

test("a design that is open in another tab is removed only after it is closed there", async ({
  page,
  context,
}) => {
  const { address, name } = await seedDesign(page, DESIGN_FILES.checkoutSync);
  const second = await context.newPage();
  await second.goto("/designs");
  await second.getByRole("button", { name: `Remove ${name} from this browser` }).click();
  const remove = second.getByRole("button", { name: "Remove", exact: true });
  await second.getByRole("dialog").getByRole("textbox").fill(name);
  await expect(second.getByText(`A design called ${name} is open in another tab.`)).toBeVisible();
  await expect(remove).toBeDisabled();

  await page.goto("about:blank");
  await remove.click();
  await expect(second.getByRole("link", { name: /checkout/i })).toHaveCount(0);
  await second.goto(address);
  await expect(second.getByRole("heading", { name: "Design not found" })).toBeVisible();
  await second.close();
});

test("a rename takes the design along, and its new address is taken too", async ({
  page,
  context,
}) => {
  await page.goto("/designs/new");
  await page.waitForURL(/\/designs\/local\//);
  await waitForBoard(page);
  await closeFirstOpenDialog(page);
  const before = new URL(page.url()).pathname;

  await page.locator("header h1 button").click();
  await locationDialog(page).getByRole("textbox", { name: "Title" }).fill("Payments Flow");
  await locationDialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/payments-flow$/);
  await nameFirstNode(page, "Named after the rename");

  const second = await context.newPage();
  await second.goto(new URL(page.url()).pathname);
  await expect(openElsewhere(second)).toBeVisible();
  const third = await context.newPage();
  await third.goto(before);
  await expect(third.getByRole("heading", { name: "Design not found" })).toBeVisible();

  // The third tab is at the old name, so the design cannot get it back while that tab is there.
  await page.locator("header h1 button").click();
  await locationDialog(page)
    .getByRole("textbox", { name: "Title" })
    .fill(before.split("/").at(-1)?.replace("-", " ") ?? "");
  await locationDialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/is open in another tab\./)).toBeVisible();
  await expect(page).toHaveURL(/\/payments-flow$/);
  await page.keyboard.press("Escape");
  await third.close();

  await page.goto("about:blank");
  await waitForBoard(second);
  expect(await firstNodeName(second)).toBe("Named after the rename");
  await second.close();
});
