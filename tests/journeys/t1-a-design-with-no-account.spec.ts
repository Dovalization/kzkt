import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

import { selectEdge } from "./board";
import { emptyWorkspace, expectEmptyWorkspace, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A design with no account (ADR-046, Phase 70). A visitor starts a design, and the tab keeps it
 * across a reload until the tab closes. A signed-in user starts one in the workspace.
 */

const UNSAVED_ADDRESS = /\/designs\/unsaved\/[a-z]+-[a-z]+$/;
const STARTER_ADDRESS = "/designs/unsaved/the-checkout-that-retries-itself-down";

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

test.describe("a visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("starts a design from the menu, and Back returns to the menu", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /^New design/ }).click();
    await expect(page).toHaveURL(UNSAVED_ADDRESS);
    await waitForBoard(page);
    await expect(page.getByText("This tab only")).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  });

  test("keeps an edit across a reload made at once", async ({ page }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(UNSAVED_ADDRESS);
    await waitForBoard(page);

    const before = (await firstNodeReplicas(page)) ?? 0;
    await addReplicas(page, 2);
    await page.reload();
    await waitForBoard(page);

    expect(await firstNodeReplicas(page)).toBe(before + 2);
  });

  test("finds the design in another tab is not there", async ({ page, context }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(UNSAVED_ADDRESS);
    const address = new URL(page.url()).pathname;

    const other = await context.newPage();
    await other.goto(address);
    await expect(
      other.getByText("This design is kept in another tab, and it is not saved."),
    ).toBeVisible();
    await expect(
      other.getByText("A new tab starts with nothing. Go back to the tab where you made it."),
    ).toBeVisible();
    await other.close();
  });

  test("sees the design in the list of this tab", async ({ page }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(UNSAVED_ADDRESS);
    await waitForBoard(page);
    const title = await page.evaluate(() => window.designStore?.getState().design.title);

    await page.goto("/designs/unsaved");
    await expect(page.getByRole("link", { name: new RegExp(title ?? "no title") })).toBeVisible();
  });

  test("starts from an example, named by its title", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "The checkout that retries itself down" }).click();
    await expect(page).toHaveURL(new RegExp(`${STARTER_ADDRESS}$`));
    await waitForBoard(page);
  });

  test("downloads a plain design file that the import form reads", async ({ page }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await expect(page).toHaveURL(new RegExp(`${STARTER_ADDRESS}$`));
    await waitForBoard(page);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("the-checkout-that-retries-itself-down.design.yaml");

    const text = readFileSync(await file.path(), "utf8");
    expect(text).toMatch(/^schema: sdc\/design@\d+$/m);
    expect(text).not.toMatch(/scenario/i);
  });

  test("holds a huge value typed into Attempts to the bound, and the board stays up", async ({
    page,
  }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await waitForBoard(page);
    await selectEdge(page, "orders-records");

    await page
      .getByRole("spinbutton", { name: /^Attempts/ })
      .first()
      .fill("1e18");

    await expect
      .poll(() =>
        page.evaluate(() => {
          const edge = window.designStore
            ?.getState()
            .design.edges.find((candidate) => candidate.id === "orders-records");
          return JSON.stringify(edge?.retry);
        }),
      )
      .toContain('"attempts":50');
    await expect(page.locator(".board canvas")).toBeVisible();
  });

  test("reads what went wrong when a solve throws", async ({ page }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await waitForBoard(page);

    // A workload with no segment list is malformed in a way that no form can produce, so the solve
    // throws on it. It stands in for a throw that nobody has found yet. It goes into the state
    // directly: setWorkload plans the class change from the segment list and would throw first.
    await page.evaluate(() => {
      const store = window.designStore;
      if (!store) throw new Error("The board has no design store");
      const { workload } = store.getState();
      store.setState({ workload: JSON.parse(JSON.stringify({ ...workload, segments: null })) });
    });

    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
    await expect(page.getByText(/TypeError/)).toBeVisible();
    await expect(page.getByText(/This tab keeps your edits as you make them/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  });

  test("reads a long title cut short at 1,024 px, clear of every control", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/designs/new");
    await expect(page).toHaveURL(UNSAVED_ADDRESS);
    await waitForBoard(page);
    await page.evaluate(() => {
      window.designStore
        ?.getState()
        .dispatch({ op: "setTitle", title: "Incandescent wheelbarrow" }, "rename", {
          skipUndo: true,
        });
    });

    const title = page.locator("header").getByTitle("Incandescent wheelbarrow");
    await expect(title).toBeVisible();
    await expect(page).toHaveTitle("Incandescent wheelbarrow · KZKT");
    await expect
      .poll(async () => {
        const titleBox = await title.boundingBox();
        const controlsBox = await page.locator("header [data-header-controls]").boundingBox();
        if (!titleBox || !controlsBox) return false;
        const isClear = titleBox.x + titleBox.width <= controlsBox.x;
        const isOnScreen = controlsBox.x + controlsBox.width <= 1024;
        return isClear && isOnScreen;
      })
      .toBe(true);
  });

  test("is still sent to sign in from every other route", async ({ page }) => {
    for (const path of ["/designs", "/connections"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in\?callbackUrl=/);
    }
  });
});

test.describe("a signed-in user", () => {
  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  test("starts a design in the workspace", async ({ page }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(/\/designs\/local\/[^/]+\/[a-z]+-[a-z]+$/);
    await waitForBoard(page);
  });
});
