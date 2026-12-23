import { expect, test } from "@playwright/test";

import { getStatusBadgeGroupBounds } from "@/board/node-frame";
import { buildProjector } from "@/board/projection";

import { selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Camera } from "@/board/projection";
import type { Page } from "@playwright/test";

/**
 * A panel that is kept open. The board is drawn in Pixi, so a mark has no element: its point on the
 * screen is worked out from the camera and the card, as the board works it out.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
  // Traffic enough to refuse requests, so the cards carry marks.
  await page.evaluate(() => {
    window.interactionStore?.getState().setTrafficFactor(8);
  });
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

interface BoardReading {
  camera: Camera;
  position: { x: number; y: number };
}

const readBoard = (page: Page, label: string): Promise<BoardReading> =>
  page.evaluate((nodeLabel) => {
    const design = window.designStore?.getState().design;
    const node = design?.nodes.find((candidate) => candidate.label === nodeLabel);
    const camera = window.interactionStore?.getState().camera;
    const position = node && design?.layout?.[node.id];
    if (!camera || !position) throw new Error(`No card is drawn for ${nodeLabel}`);
    return { camera, position };
  }, label);

/** The centre of the first mark under a card, in the page. */
const findMark = async (page: Page, label: string) => {
  const { camera, position } = await readBoard(page, label);
  const box = await page.locator(".board canvas").boundingBox();
  if (!box) throw new Error("The board has no canvas");
  const bounds = getStatusBadgeGroupBounds(position, [1], 0);
  const point = buildProjector(camera, { width: box.width, height: box.height }).project({
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  });
  return { x: box.x + point.x, y: box.y + point.y };
};

const panel = (page: Page) => page.locator("[data-slot=popover-content]");

test("a press keeps a mark's panel, a press elsewhere closes it, and Enter opens it", async ({
  page,
}) => {
  await expect
    .poll(async () => {
      const mark = await findMark(page, "Checkout API");
      await page.mouse.click(mark.x, mark.y);
      return panel(page).count();
    })
    .toBe(1);
  // The panel stays with the pointer gone, and the press selected the node.
  await page.mouse.move(5, 5);
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "More actions" })).toBeVisible();

  await page.getByRole("button", { name: /^Traffic, / }).click();
  await expect(panel(page)).toHaveCount(0);

  await selectNode(page, "Checkout API");
  // Enter is the board's while the board has the keyboard, which is the body.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
});
