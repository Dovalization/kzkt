import { expect } from "@playwright/test";

import { selectNode } from "./board";
import { test } from "./journey-test";
import {
  DESIGN_FILES,
  emptyWorkspace,
  expectEmptyWorkspace,
  seedDesign,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * R3 of `docs/reference/JOURNEYS.md`: my own change, from the board.
 *
 * The test makes its own design, so it starts from an empty workspace and leaves one. A design in a
 * workspace has no remote, so the half of R3.1 that says "at the remote too" needs a remote, and
 * no journey reaches one (`docs/roadmaps/53-nothing-is-lost.md`).
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const CHECKOUT_NODE_ID = "checkout";

const checkoutReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(
    (nodeId) =>
      window.designStore?.getState().design.nodes.find((node) => node.id === nodeId)?.replicas,
    CHECKOUT_NODE_ID,
  );

const addCheckoutReplica = (page: Page): Promise<void> =>
  page.evaluate((nodeId) => {
    const store = window.designStore;
    const node = store?.getState().design.nodes.find((candidate) => candidate.id === nodeId);
    if (!store || !node) throw new Error(`The design has no node ${nodeId}`);
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas: node.replicas + 1 }, "scale");
  }, CHECKOUT_NODE_ID);

/**
 * The git button of the bottom bar. Its name says where the work is, and its text is the branch,
 * marked with `*` while the work is not committed.
 */
const gitButton = (page: Page) => page.getByRole("button", { name: / — main$/ });

test("R3.1: my edit is still there after I close the tab, and the bar says where it is", async ({
  page,
}) => {
  const { address } = await seedDesign(page, DESIGN_FILES.checkoutSync);
  const replicasBefore = await checkoutReplicas(page);
  expect(replicasBefore).toBeDefined();
  await expect(gitButton(page)).toHaveAccessibleName("Only in this browser — main");
  await expect(gitButton(page)).toHaveText("main");

  await addCheckoutReplica(page);
  await expect(gitButton(page)).toHaveAccessibleName("Uncommitted — main");
  await expect(gitButton(page)).toHaveText("main*");

  // A blank page ends the board's page at once, the way a closed tab does.
  await page.goto("about:blank");
  await page.goto(address);
  await waitForBoard(page);

  expect(await checkoutReplicas(page)).toBe((replicasBefore ?? 0) + 1);
  await expect(gitButton(page)).toHaveAccessibleName("Uncommitted — main");

  await gitButton(page).click();
  await expect(page.getByText("Local only")).toBeVisible();
  await page.getByRole("button", { name: "Commit on main" }).click();

  await expect(gitButton(page)).toHaveAccessibleName("Only in this browser — main");
  await expect(gitButton(page)).toHaveText("main");
});

/** Types the count into the Replicas field of the inspector with the keyboard, as a person does. */
const typeCheckoutReplicas = async (page: Page, replicas: number): Promise<void> => {
  await selectNode(page, "Checkout API");
  await page.getByRole("textbox", { name: "Replicas", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(String(replicas));
};

/** What a phone does when somebody leaves the browser: the page is hidden, and later it goes. */
const hidePage = (page: Page): Promise<void> =>
  page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });

/*
 * Nothing makes an edit survive a tab that closes before its write lands, a few hundred
 * milliseconds after the edit. So the case waits for the bar, which changes when the write lands,
 * and does not race a close against the write.
 */
test("R3.1: a hidden tab that closes keeps my edit once the bar says where it is", async ({
  page,
  context,
}) => {
  const { address } = await seedDesign(page, DESIGN_FILES.checkoutSync);
  const replicasWanted = ((await checkoutReplicas(page)) ?? 0) + 1;
  await page.goto("about:blank");

  const tab = await context.newPage();
  await tab.goto(address);
  await waitForBoard(tab);
  await typeCheckoutReplicas(tab, replicasWanted);
  await hidePage(tab);
  await expect(gitButton(tab)).toHaveAccessibleName("Uncommitted — main");
  await tab.close();

  await page.goto(address);
  await waitForBoard(page);
  expect(await checkoutReplicas(page)).toBe(replicasWanted);
});
