import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";

import { watchConsole } from "./journey-test";

import type { Browser, BrowserContextOptions, Page, TestInfo } from "@playwright/test";

/**
 * What a journey calls from its hooks: `beforeAll` or `beforeEach` checks that the workspace starts
 * empty and seeds what the tests need, and `afterAll` or `afterEach` empties it again.
 *
 * Designs live in this browser's IndexedDB and nowhere else, so emptying the workspace deletes every
 * design a journey made. A suite whose tests share a seeded design opens one page for all of them
 * with `openSharedPage`; a test that needs its own design uses the `page` fixture.
 */

/** The designs a journey can seed: files the audit committed, imported the way a user imports one. */
export const DESIGN_FILES = {
  checkoutSync: "docs/evidence/testbeds/product-audit/checkout-sync.design.yaml",
  checkoutQueued: "docs/evidence/testbeds/product-audit/checkout-queued.design.yaml",
  filler: "docs/evidence/testbeds/product-audit/filler.design.yaml",
} as const;

/**
 * A page on the app's origin where no app code runs.
 *
 * The checks read this origin's storage, and a database that an open app page still holds cannot be
 * deleted: the request waits for the page to close it. A static image holds nothing open.
 */
const STORAGE_PROBE = "/opengraph-image.jpg";

const appDatabases = (page: Page): Promise<string[]> =>
  page.evaluate(async () =>
    (await indexedDB.databases()).map((database) => database.name ?? "(unnamed)"),
  );

const storedKeyCount = (page: Page): Promise<number> => page.evaluate(() => localStorage.length);

const tabKeyCount = (page: Page): Promise<number> => page.evaluate(() => sessionStorage.length);

/** Fails when this browser holds any data of the app. */
export const expectEmptyWorkspace = async (page: Page): Promise<void> => {
  await page.goto(STORAGE_PROBE);
  expect(await appDatabases(page), "the workspace holds a database").toEqual([]);
  expect(await storedKeyCount(page), "the workspace holds stored data").toBe(0);
  expect(await tabKeyCount(page), "the tab holds stored data").toBe(0);
};

/** Deletes every design and every stored preference, then checks. */
export const emptyWorkspace = async (page: Page): Promise<void> => {
  await page.goto(STORAGE_PROBE);
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        ({ name }) =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.deleteDatabase(name ?? "");
            request.onsuccess = () => {
              resolve();
            };
            request.onerror = () => {
              reject(new Error(`Could not delete ${name ?? "a database"}`));
            };
            request.onblocked = () => {
              reject(new Error(`${name ?? "A database"} is still open`));
            };
          }),
      ),
    );
  });
  await expectEmptyWorkspace(page);
};

/**
 * One page for a whole suite, in a browser context of its own, checked empty.
 *
 * `beforeAll` has no `page` fixture, so this builds the context from the project's own options:
 * the base URL, the viewport and the saved sign-in.
 */
export const openSharedPage = async (browser: Browser, { project }: TestInfo): Promise<Page> => {
  const { baseURL, viewport, storageState } = project.use;
  const options: BrowserContextOptions = {
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(viewport === undefined ? {} : { viewport }),
    ...(storageState === undefined ? {} : { storageState }),
  };
  const context = await browser.newContext(options);
  watchConsole(context);
  const page = await context.newPage();
  await expectEmptyWorkspace(page);
  return page;
};

/** Waits until the board is drawn and the dev build has put its design store on `window`. */
export const waitForBoard = async (page: Page): Promise<void> => {
  await expect(page.locator(".board canvas")).toBeVisible();
  await page.waitForFunction(() => window.designStore !== undefined);
};

/** Whether the page would ask before it goes, which it does while a write is pending. */
export const isWritePending = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

/** What a tab says in place of a design that another tab has. */
export const openElsewhere = (page: Page) =>
  page.getByRole("heading", { name: /^This (design|scenario) is already open in another tab\.$/ });

export const locationDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Title and location" });

export interface OpenedDesign {
  /** The path of the design's board. */
  address: string;
  /** The design's name, the last part of its address. */
  name: string;
}

const openedDesign = async (page: Page): Promise<OpenedDesign> => {
  await page.waitForURL(/\/designs\/local\//);
  await waitForBoard(page);
  const address = new URL(page.url()).pathname;
  return { address, name: address.split("/").at(-1) ?? "" };
};

export const newDesignDialog = (page: Page) => page.getByRole("dialog", { name: "New design" });

/** Presses Create in the window of a new design, under the title that it drew, and opens the board. */
export const createFromWindow = async (page: Page): Promise<OpenedDesign> => {
  const title = newDesignDialog(page).getByRole("textbox", { name: "Title" });
  await expect(title).not.toHaveValue("");
  await newDesignDialog(page).getByRole("button", { name: "Create" }).click();
  return openedDesign(page);
};

/** Imports a design file through the import form, the way a user does, and opens its board. */
export const seedDesign = async (page: Page, designFile: string): Promise<OpenedDesign> => {
  const designText = readFileSync(designFile, "utf8");
  await page.goto("/designs/import");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByRole("textbox", { name: "Text of the file" }).fill(designText);
  await page.getByRole("button", { name: "Open on the board" }).click();
  return openedDesign(page);
};

/**
 * What a suite's `beforeAll` opens for the tests after it.
 *
 * A holder rather than a `let`, because the lint rule asks for const flow. A test that runs without
 * its `beforeAll` fails with a message that says so, instead of on an undefined page.
 */
export const suiteState = <State extends object>() => {
  const holder: { current?: State } = {};
  return {
    set: (state: State) => {
      holder.current = state;
    },
    get: (): State => {
      if (holder.current === undefined) throw new Error("The suite's beforeAll did not run");
      return holder.current;
    },
  };
};

/** Starts an empty design in this browser from the designs page, and opens its board. */
export const newDesign = async (page: Page, title: string): Promise<OpenedDesign> => {
  await page.goto("/designs");
  await page.getByRole("button", { name: "New design" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  // With no repository listed, the one home is stated rather than offered as a choice.
  const thisBrowser = page.getByRole("radio", { name: /My local designs/ });
  if (await thisBrowser.isVisible()) await thisBrowser.click();
  await page.getByRole("button", { name: "Create" }).click();
  return openedDesign(page);
};
