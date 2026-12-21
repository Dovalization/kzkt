import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

import { selectEdge, selectNode } from "./board";
import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  locationDialog,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * A design with no account (ADR-047). A visitor starts a design in the store this browser shares,
 * and every tab of the browser opens it. A signed-in user starts one in "My local designs".
 */

const SHARED_ADDRESS = /\/designs\/local\/public\/[a-z]+-[a-z]+$/;
const STARTER_TITLE = "The checkout that retries itself down";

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
  await page.locator("header").getByTitle(current.replace(" · KZKT", "")).click();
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

  test("starts a design from the menu, and Back returns to the menu", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("No designs yet. Start one below.")).toBeVisible();
    await page.getByRole("link", { name: /^New design/ }).click();
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  });

  test("keeps an edit across a reload once the bar says it is in the working tree", async ({
    page,
  }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    await closeFirstOpenDialog(page);

    const before = (await firstNodeReplicas(page)) ?? 0;
    await addReplicas(page, 2);
    await expect(page.getByRole("button", { name: "Uncommitted — main" })).toBeVisible();
    await page.reload();
    await waitForBoard(page);

    expect(await firstNodeReplicas(page)).toBe(before + 2);
  });

  test("opens the design in another tab of this browser", async ({ page, context }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    const address = new URL(page.url()).pathname;

    const other = await context.newPage();
    await other.goto(address);
    await waitForBoard(other);
    await other.close();
  });

  test("reaches the shared store from the menu, sees the design there, and Home goes back", async ({
    page,
  }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    const name = new URL(page.url()).pathname.split("/").at(-1) ?? "no name";
    const title = await page.evaluate(() => window.designStore?.getState().design.title ?? "");
    expect(title).not.toBe("");

    await page.goto("/");
    const continuePanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Continue" }),
    });
    await expect(continuePanel.getByRole("link", { name: title })).toBeVisible();
    await continuePanel.getByRole("link", { name: "All designs" }).click();
    await expect(page).toHaveURL(/\/designs\/local\/public$/);
    await expect(page.getByRole("link", { name: title })).toHaveAttribute(
      "href",
      new RegExp(`/${name}$`),
    );

    await page.getByRole("main").getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("follows an address from before ADR-047 to the shared store", async ({ page }) => {
    await page.goto("/designs/unsaved/brave-otter");
    await expect(page).toHaveURL(/\/designs\/local\/public\/brave-otter$/);
    await expect(page.getByText("This browser has no design called brave-otter.")).toBeVisible();
  });

  test("starts from a starter, named by a drawn name, with the starter's title as its description", async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .getByRole("listitem")
      .filter({ hasText: STARTER_TITLE })
      .getByRole("link", { name: "Open as a design" })
      .click();
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);

    const design = await page.evaluate(() => window.designStore?.getState().design);
    expect(design?.title).not.toBe(STARTER_TITLE);
    expect(design?.meta?.description).toBe(STARTER_TITLE);
  });

  test("downloads a plain design file that the import form reads", async ({ page }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    const designName = new URL(page.url()).pathname.split("/").pop();
    await waitForBoard(page);
    await closeFirstOpenDialog(page);

    await page.getByRole("button", { name: /— main$/ }).click();
    await page.getByRole("button", { name: "Export design file" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`${designName}.design.yaml`);

    const text = readFileSync(await file.path(), "utf8");
    expect(text).toMatch(/^schema: kzkt\/design@\d+$/m);
    expect(text).toContain(`description: ${STARTER_TITLE}`);
    expect(text).not.toMatch(/scenario/i);
  });

  test("holds a huge value typed into Attempts to the bound, and the board stays up", async ({
    page,
  }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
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
    await expect(page.locator("pre").filter({ hasText: /TypeError/ })).toBeVisible();
    await expect(page.getByText(/Your edits are saved as you make them/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
    await expect
      .poll(() => consoleErrors.find((line) => /The solve worker failed/.test(line)))
      .toMatch(/TypeError.*\.(ts|js)/);
  });

  test("reads a long title cut short at 1,024 px, clear of every control", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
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

  test("tells a screen under 1,024 px that KZKT is made for a wider one", async ({ page }) => {
    const notice = page.getByRole("dialog").filter({ hasText: /1,024 px wide or more/ });
    const sheet = page.getByRole("dialog").filter({ hasNotText: /1,024 px wide or more/ });
    const inspectorButton = page.getByRole("button", { name: "Open the inspector" });

    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/designs/new?starter=checkout.fan-out");
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
    await expect(notice).toBeHidden();
    await expect(inspectorButton).toBeHidden();

    await page.setViewportSize({ width: 800, height: 800 });
    await expect(notice).toBeVisible();
    await expect(inspectorButton).toBeHidden();

    await page.setViewportSize({ width: 390, height: 800 });
    await expect(notice).toBeVisible();
    await expect(inspectorButton).toBeVisible();
    await expect(inspectorButton).toHaveAttribute("aria-disabled", "true");

    await selectNode(page, "Checkout API");
    await inspectorButton.click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await notice.hover();
    await notice.getByRole("button", { name: "Close toast" }).click();
    await expect(notice).toBeHidden();
    await page.reload();
    await waitForBoard(page);
    await expect(inspectorButton).toBeVisible();
    await expect(notice).toBeHidden();
  });

  test("renames a design, and its address follows with no reload", async ({ page }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
    await markThePage(page);

    await openLocationDialog(page);
    await renameInDialog(page, "Payments Flow");

    await expect(page).toHaveURL(/\/designs\/local\/public\/payments-flow$/);
    await expect(page.getByText(/at a new address/)).toBeVisible();
    expect(await isPageMarked(page)).toBe(true);
    await page.reload();
    await waitForBoard(page);
    await expect(page).toHaveTitle("Payments Flow · KZKT");
  });

  test("is refused a name that another design here has", async ({ page }) => {
    await page.goto("/designs/new?starter=checkout.fan-out");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    const takenTitle = await page.evaluate(() => window.designStore?.getState().design.title ?? "");
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    await waitForBoard(page);
    const address = page.url();
    await closeFirstOpenDialog(page);

    await openLocationDialog(page);
    await renameInDialog(page, takenTitle);

    await expect(page.getByText(/There is already a design called/)).toBeVisible();
    expect(page.url()).toBe(address);
  });

  test("sees the title and location dialog once over a new design, and Escape changes nothing", async ({
    page,
  }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    const address = page.url();
    await waitForBoard(page);
    await expect(locationDialog(page).getByText(/Kept in this browser/)).toBeVisible();
    await expect(locationDialog(page).getByRole("link", { name: "Sign in" })).toBeVisible();

    await closeFirstOpenDialog(page);
    expect(page.url()).toBe(address);
    await page.reload();
    await waitForBoard(page);
    await expect(locationDialog(page)).toBeHidden();
  });

  test("is still sent to sign in from every other route", async ({ page }) => {
    for (const path of ["/designs", "/connections", "/designs/local/ada"]) {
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

  test("signs in from a shared design, then moves it to My local designs", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.goto("/designs/new");
    await expect(page).toHaveURL(SHARED_ADDRESS);
    const name = new URL(page.url()).pathname.split("/").at(-1) ?? "no name";
    await waitForBoard(page);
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
    await expect(page.getByText(`This browser has no design called ${name}.`)).toBeVisible();
  });

  test("renames a design in My local designs, and its address follows with no reload", async ({
    page,
  }) => {
    await page.goto("/designs/new");
    await expect(page).toHaveURL(/\/designs\/local\/[^/]+\/[a-z]+-[a-z]+$/);
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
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
