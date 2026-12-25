import { expect } from "@playwright/test";

import { test } from "./journey-test";
import { emptyWorkspace, expectEmptyWorkspace, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A scenario with no account. A visitor's attempt goes to the store this browser shares, as a
 * visitor's design does (ADR-047).
 */

const SCENARIO = "/scenarios/checkout.fan-out";
const SCENARIO_TITLE = "The checkout that retries itself down";
const FINDING_TITLE = "Retries with no timeout";

const firstNodeReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(() => window.designStore?.getState().design.nodes[0]?.replicas);

const addReplicas = (page: Page, count: number): Promise<void> =>
  page.evaluate((extra) => {
    const store = window.designStore;
    const node = store?.getState().design.nodes[0];
    if (!store || !node) throw new Error("The design has no node");
    store
      .getState()
      .dispatch({ op: "setReplicas", nodeId: node.id, replicas: node.replicas + extra }, "scale");
  }, count);

/** Whether the page would ask before it goes, which it does while a write is pending. */
const isWritePending = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

test.describe("a visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("opens a scenario from the menu, submits it, and then sees the issues", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("listitem")
      .filter({ hasText: SCENARIO_TITLE })
      .getByRole("link", { name: "Open the scenario" })
      .click();
    await expect(page).toHaveURL(SCENARIO);
    await waitForBoard(page);
    await expect(page.getByText("Issues are hidden in a scenario")).toBeVisible();
    await expect(page.getByRole("button", { name: /open Issues/i })).toHaveCount(0);
    await expect(page.getByText(FINDING_TITLE)).toHaveCount(0);

    await page
      .getByRole("button", { name: new RegExp(`^${SCENARIO_TITLE}`), expanded: false })
      .click();
    const submit = page.getByRole("button", { name: "Submit", exact: true });
    // The panel opens over some frames. A click before the end scrolls the clipped panel to the
    // button, which then slides from under the press.
    await expect(submit).toBeInViewport({ ratio: 1 });
    await submit.click();

    await expect(page.getByText(FINDING_TITLE).first()).toBeVisible();
  });

  test("keeps an attempt across a reload once it is written, and another tab opens it", async ({
    page,
    context,
  }) => {
    await page.goto(SCENARIO);
    await waitForBoard(page);
    const before = (await firstNodeReplicas(page)) ?? 0;

    await addReplicas(page, 2);
    expect(await isWritePending(page)).toBe(true);
    await expect.poll(() => isWritePending(page)).toBe(false);
    await page.reload();
    await waitForBoard(page);
    expect(await firstNodeReplicas(page)).toBe(before + 2);

    const other = await context.newPage();
    await other.goto(SCENARIO);
    await waitForBoard(other);
    await expect.poll(() => firstNodeReplicas(other)).toBe(before + 2);
    await other.close();
  });
});
