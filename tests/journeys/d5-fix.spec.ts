import { expect, test } from "@playwright/test";

import { selectEdge } from "./board";
import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Locator, Page } from "@playwright/test";

/**
 * D5 of `docs/reference/JOURNEYS.md`: the fix that a warning proposes, on the starter of the
 * scenario "The checkout that retries itself down", which fires `retry.without-timeout` with
 * nothing broken by hand. A visitor can open it with no account, so the suite needs no sign-in.
 */
const SCENARIO = "/scenarios/checkout.fan-out";
const FINDING_TITLE = "Retries with no timeout";

test.describe("a visitor with a warning", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await expectEmptyWorkspace(page);
    await page.goto(SCENARIO);
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
    await expect(page.getByText(FINDING_TITLE).first()).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    await emptyWorkspace(page);
  });

  const edgesOfTheDesign = (page: Page): Promise<string | undefined> =>
    page.evaluate(() => JSON.stringify(window.designStore?.getState().design.edges));

  // From the keyboard: the one row sits under the dev build's indicator, which takes a click.
  const openFixPreview = async (page: Page): Promise<void> => {
    await page.getByRole("button", { name: /^Preview fix for retries with no timeout/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: FINDING_TITLE })).toBeVisible();
  };

  test("one finding about two calls is one row, and the tab and the bar count it once", async ({
    page,
  }) => {
    await expect(page.getByText(FINDING_TITLE)).toHaveCount(1);
    await expect(page.getByRole("tab", { name: /Issues/ })).toHaveText(/Issues\s*1$/i);
    await expect(
      page.getByRole("button", { name: "1 errors, 0 warnings — open Issues" }),
    ).toBeVisible();
  });

  test("D5.2: the preview shows what the fix changes before it is applied", async ({ page }) => {
    const edgesBefore = await edgesOfTheDesign(page);

    await openFixPreview(page);
    const preview = page.getByRole("dialog", { name: FINDING_TITLE });

    // The change in words, and the three headline figures before and after.
    await expect(preview.getByText(/timeout/i).first()).toBeVisible();
    for (const figure of [/p99/i, /errors/i, /served/i]) {
      await expect(preview.getByText(figure).first()).toBeVisible();
    }
    await expect(preview.locator("svg.lucide-arrow-right").first()).toBeVisible();
    await expect(preview.getByText(`Clears: ${FINDING_TITLE}`, { exact: false })).toBeVisible();
    // A preview changes nothing.
    expect(await edgesOfTheDesign(page)).toBe(edgesBefore);
  });

  test("D5.2: the fix is one step, and one undo reverts it", async ({ page }) => {
    const edgesBefore = await edgesOfTheDesign(page);

    await openFixPreview(page);
    await page.getByRole("button", { name: /^Apply (fix|anyway)$/ }).click();

    await expect(page.getByText(FINDING_TITLE)).toHaveCount(0);
    expect(await edgesOfTheDesign(page)).not.toBe(edgesBefore);

    await page.evaluate(() => {
      window.designStore?.getState().undo();
    });

    await expect(page.getByText(FINDING_TITLE).first()).toBeVisible();
    expect(await edgesOfTheDesign(page)).toBe(edgesBefore);
  });

  test("where no size helps, the dialog says why and leads to the timeout", async ({ page }) => {
    await page.evaluate(() => {
      window.designStore?.getState().dispatch(
        {
          op: "patchEdge",
          edgeId: "orders-ledger",
          patch: {
            timeoutMs: 10,
            circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 },
          },
        },
        "a breaker and a timeout that is too short",
      );
    });

    await page.getByRole("button", { name: /^Preview fix for breaker would be open/i }).focus();
    await page.keyboard.press("Enter");
    const noFix = page.getByRole("dialog", { name: "Breaker would be open" });
    await expect(noFix.getByText(/^More replicas of Order ledger do not help/)).toBeVisible();
    await noFix.getByRole("button", { name: "Show timeout" }).click();

    await expect(noFix).toBeHidden();
    const timeout = page.getByRole("spinbutton", { name: "Timeout" });
    await expect(timeout).toBeFocused();
    await expect(timeout).toBeInViewport({ ratio: 1 });
    await expect(timeout).toHaveValue("10");
  });

  // The pointer moves as a person's does, because a panel that a hover opened closes when it leaves.
  const STILL_MS = 250;

  const movePointerTo = async (page: Page, target: Locator): Promise<void> => {
    // The inspector slides in, so the button is measured once it stands still. On a slow machine
    // two measures a few milliseconds apart can fall between two frames of the slide.
    const measured = { box: await target.boundingBox() };
    await expect(async () => {
      const before = measured.box;
      await page.waitForTimeout(STILL_MS);
      measured.box = await target.boundingBox();
      expect(measured.box).toEqual(before);
    }).toPass();
    const { box } = measured;
    if (!box) throw new Error("the target should be on the page");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  };

  for (const opening of ["hover", "press"] as const) {
    test(`D5.2: the fix applies from the issues in an edge's status, opened by ${opening}`, async ({
      page,
    }) => {
      const edgesBefore = await edgesOfTheDesign(page);
      // The finding is about the two calls from Checkout API, so the node itself has no issues.
      await selectEdge(page, "orders-ledger");

      const status = page.locator("[data-slot=status-section]");
      await movePointerTo(page, status.getByRole("button", { name: "1 issue", exact: true }));
      if (opening === "press") await page.mouse.down();
      if (opening === "press") await page.mouse.up();
      const issues = page.getByRole("dialog", { name: "Issues", exact: true });
      await expect(issues.getByText("on 2 edges")).toBeVisible();

      const wrench = issues.getByRole("button", {
        name: /^Preview fix for retries with no timeout/i,
      });
      await movePointerTo(page, wrench);
      await page.mouse.down();
      await page.mouse.up();
      const apply = page.getByRole("button", { name: /^Apply (fix|anyway)$/ });
      await movePointerTo(page, apply);
      await expect(page.getByRole("dialog", { name: FINDING_TITLE })).toBeVisible();
      await page.mouse.down();
      await page.mouse.up();

      await expect(page.getByText(FINDING_TITLE)).toHaveCount(0);
      expect(await edgesOfTheDesign(page)).not.toBe(edgesBefore);
    });
  }
});
