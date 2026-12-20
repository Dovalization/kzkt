import { expect, test } from "@playwright/test";

import { openTrafficPanel } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Camera } from "@/board/projection";
import type { Page } from "@playwright/test";

/**
 * The traffic strip covers the top of the board. A board that is still framed to the whole cell
 * reframes under it, and one that the user moved is left where it is.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const readCamera = (page: Page) => page.evaluate(() => window.interactionStore?.getState().camera);

const readSettledCamera = async (page: Page, attemptsLeft = 20): Promise<Camera> => {
  const before = await readCamera(page);
  await page.waitForTimeout(300);
  const after = await readCamera(page);
  if (JSON.stringify(before) === JSON.stringify(after) && after) return after;
  if (attemptsLeft === 0) throw new Error("the camera did not settle");
  return readSettledCamera(page, attemptsLeft - 1);
};

const closeTrafficStrip = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "Close the traffic strip" }).click();
  await expect(page.getByRole("region", { name: "Traffic" })).toBeHidden();
};

test("a framed board reframes under the strip when it opens, and back when it shuts", async ({
  page,
}) => {
  const framed = await readSettledCamera(page);

  await openTrafficPanel(page);
  await expect.poll(() => readCamera(page)).not.toEqual(framed);
  const underStrip = await readSettledCamera(page);
  expect(underStrip.zoom).toBeLessThan(framed.zoom);

  await closeTrafficStrip(page);
  await expect
    .poll(async () => (await readCamera(page))?.zoom ?? 0)
    .toBeGreaterThan(underStrip.zoom);
});

test("a board that the user moved stays where it is when the strip opens", async ({ page }) => {
  await page.evaluate(() => {
    const interaction = window.interactionStore?.getState();
    if (!interaction) return;
    interaction.setCamera({ ...interaction.camera, focusX: interaction.camera.focusX + 120 });
  });
  const moved = await readCamera(page);

  await openTrafficPanel(page);
  await page.waitForTimeout(500);

  expect(await readCamera(page)).toEqual(moved);
});
