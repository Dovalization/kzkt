import { expect } from "@playwright/test";

import { test } from "./journey-test";
import {
  createFromWindow,
  emptyWorkspace,
  expectEmptyWorkspace,
  locationDialog,
  newDesignDialog,
  openElsewhere,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A design with no account (ADR-047). A visitor starts a design in the store this browser shares,
 * and every tab of the browser opens it. A signed-in user starts one in "My local designs".
 */

const SHARED_ADDRESS = /\/designs\/local\/public\/[a-z]+-[a-z]+$/;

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

const openLocationDialog = async (page: Page): Promise<void> => {
  const current = await page.title();
  await page
    .locator("header")
    .getByRole("button", { name: current.replace(" · KZKT", ""), exact: true })
    .click();
  await expect(locationDialog(page)).toBeVisible();
};

const renameInDialog = async (page: Page, title: string, button = "Save"): Promise<void> => {
  await locationDialog(page).getByRole("textbox", { name: "Title" }).fill(title);
  await locationDialog(page).getByRole("button", { name: button, exact: true }).click();
};

/** A mark on `window` and on the store, which a reload or a new opening of the board would lose. */
const markThePage = (page: Page): Promise<void> =>
  page.evaluate(() => {
    Object.assign(window, { storeBeforeRename: window.designStore });
  });

const isPageMarked = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => (window as { storeBeforeRename?: unknown }).storeBeforeRename === window.designStore,
  );

test.describe("a visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("starts a design from the menu, edits it, and finds it again after a reload, in another tab and in the list", async ({
    page,
    context,
  }) => {
    await page.goto("/home");
    await expect(
      page.getByRole("heading", { level: 1, name: "How much traffic can your system take?" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Continue" })).toHaveCount(0);
    // Cancel makes nothing: the start page stays, with nothing to continue.
    await page.getByRole("button", { name: "New design" }).click();
    await newDesignDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(newDesignDialog(page)).toBeHidden();
    await expect(page.getByRole("heading", { name: "Continue" })).toHaveCount(0);

    await page.getByRole("button", { name: "New design" }).click();
    const { address } = await createFromWindow(page);
    await expect(page).toHaveURL(SHARED_ADDRESS);
    const title = await page.evaluate(() => window.designStore?.getState().design.title ?? "");
    expect(title).not.toBe("");

    await openLocationDialog(page);
    await expect(locationDialog(page).getByText(/Kept in this browser/)).toBeVisible();
    await expect(locationDialog(page).getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(locationDialog(page)).toBeHidden();

    const replicas = ((await firstNodeReplicas(page)) ?? 0) + 2;
    await addReplicas(page, 2);
    await expect(page.getByRole("button", { name: "Uncommitted — main" })).toBeVisible();
    await page.reload();
    await waitForBoard(page);
    await expect(locationDialog(page)).toBeHidden();
    expect(await firstNodeReplicas(page)).toBe(replicas);

    const other = await context.newPage();
    await other.goto(address);
    await expect(openElsewhere(other)).toBeVisible();
    await page.goto("/home");
    await waitForBoard(other);
    expect(await firstNodeReplicas(other)).toBe(replicas);
    await other.close();

    const continuePanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Continue" }),
    });
    await expect(continuePanel.getByRole("link", { name: title })).toBeVisible();
    await continuePanel.getByRole("link", { name: "All designs" }).click();
    await expect(page).toHaveURL(/\/designs\/local\/public$/);
    await expect(page.getByRole("link", { name: title })).toHaveAttribute("href", address);
    await page.getByRole("main").getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/home$/);

    // Back from a new board leads to the start page, with no window.
    await page.getByRole("button", { name: "New design" }).click();
    await createFromWindow(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/home$/);
    await expect(newDesignDialog(page)).toBeHidden();
  });

  test("reads what went wrong when a solve throws", async ({ page, expectLine }) => {
    expectLine(
      /The solve worker failed/,
      "The solve on the worker throws on the workload that the test breaks.",
    );
    expectLine(
      /TypeError: Cannot read properties of null \(reading 'map'\)/,
      "The same throw on the main thread, which the error page shows.",
    );

    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    await page.goto("/designs/new?starter=checkout.fan-out");
    await waitForBoard(page);

    // A workload with no segment list is malformed in a way that no form can produce, so the solve
    // throws on it. It stands in for a throw that nobody has found yet. It goes into the state
    // directly: setWorkload plans the class change from the segment list and would throw first.
    await page.evaluate(() => {
      const store = window.designStore;
      if (!store) throw new Error("The board has no design store");
      const { workload } = store.getState();
      store.setState({
        workload: JSON.parse(JSON.stringify({ ...workload, requestClasses: null })),
      });
    });

    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
    await expect(page.getByText("TypeError", { exact: true })).toBeVisible();
    await expect(page.getByText(/Your edits are saved as you make them/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
    await expect
      .poll(() => consoleErrors.find((line) => /The solve worker failed/.test(line)))
      .toMatch(/TypeError.*\.(ts|js)/);
  });
});

test.describe("a signed-in user", () => {
  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("signs in from a shared design, then moves it to My local designs", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.goto("/designs/new");
    const { name } = await createFromWindow(page);
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await openLocationDialog(page);
    await locationDialog(page).getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Sign in as this email address").fill("journeys@example.test");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/designs/local/public/${name}$`));
    await waitForBoard(page);
    await markThePage(page);

    await openLocationDialog(page);
    await locationDialog(page).getByRole("radio", { name: "My local designs" }).click();
    await expect(locationDialog(page).getByText(/Encrypted, and opens only/)).toBeVisible();
    await locationDialog(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`/designs/local/(?!public/)[^/]+/${name}$`));
    await expect(page.getByText("Moved to My local designs")).toBeVisible();
    expect(await isPageMarked(page)).toBe(true);
    await page.goto(`/designs/local/public/${name}`);
    await expect(page.getByText(`${name} is not in this browser.`)).toBeVisible();
  });

  test("renames a design in My local designs, and its address follows with no reload", async ({
    page,
  }) => {
    await page.goto("/designs/new");
    await createFromWindow(page);
    await expect(page).toHaveURL(/\/designs\/local\/[^/]+\/[a-z]+-[a-z]+$/);
    await markThePage(page);

    await openLocationDialog(page);
    await renameInDialog(page, "Payments Flow");

    await expect(page).toHaveURL(/\/designs\/local\/(?!public\/)[^/]+\/payments-flow$/);
    expect(await isPageMarked(page)).toBe(true);
    await page.reload();
    await waitForBoard(page);
    await expect(page).toHaveTitle("Payments Flow · KZKT");
  });
});
