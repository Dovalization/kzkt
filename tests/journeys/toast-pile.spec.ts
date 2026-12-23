import { expect, test } from "@playwright/test";

import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * The pile of messages under a real pointer, which is the only thing that shows what a hit test
 * does while a card leaves. Three messages are raised by copying the design file three times.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/designs/new?starter=checkout.fan-out");
  await waitForBoard(page);
  await closeFirstOpenDialog(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const cards = (page: Page) => page.locator("[data-slot=toast]:not([data-ending-style])");
const pile = (page: Page) => page.locator("[data-slot=toast-viewport]");

/** Raises three messages and spreads them with the pointer on the front one. */
const spreadThree = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: /— main/ }).click();
  await page.getByRole("button", { name: "Export design file" }).click();
  const copy = page.getByRole("button", { name: "Copy", exact: true });
  await copy.click();
  await copy.click();
  await copy.click();
  await expect(cards(page)).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /^Export / })).toBeHidden();
  await cards(page).first().hover();
  await expect(pile(page)).toHaveAttribute("data-expanded", "");
  // The cards are still on their way to their places.
  await page.waitForTimeout(500);
};

/** Presses with the pointer where it is, and counts the frames of the next 600 ms that fold. */
const countFoldedFrames = async (page: Page): Promise<number> => {
  await page.evaluate(() => {
    const viewport = document.querySelector("[data-slot=toast-viewport]");
    const frames: boolean[] = [];
    Object.assign(window, { pileFrames: frames });
    viewport?.addEventListener(
      "pointerdown",
      () => {
        const startedAtMs = performance.now();
        const read = () => {
          frames.push(!viewport.hasAttribute("data-expanded"));
          if (performance.now() - startedAtMs < 600) requestAnimationFrame(read);
        };
        requestAnimationFrame(read);
      },
      { once: true },
    );
  });
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(800);
  return page.evaluate(
    () => (window as unknown as { pileFrames: boolean[] }).pileFrames.filter(Boolean).length,
  );
};

const pointAtClose = async (page: Page, position: number): Promise<void> => {
  const card = cards(page).nth(position);
  await card.hover();
  await card.getByRole("button", { name: "Close toast" }).hover();
};

for (const [position, name] of ["first", "middle", "last"].entries()) {
  test(`the pile stays spread while its ${name} card of three is closed`, async ({ page }) => {
    await spreadThree(page);
    await pointAtClose(page, position);

    expect(await countFoldedFrames(page)).toBe(0);
    await expect(cards(page)).toHaveCount(2);
  });
}

test("the pile folds when the pointer leaves, and what was under it can be pressed", async ({
  page,
}) => {
  await spreadThree(page);
  await pointAtClose(page, 2);
  const under = await cards(page).nth(2).boundingBox();
  if (!under) throw new Error("the last card has no box");
  // A control of the page, where the last card was, and so under the area that held the pile.
  await page.evaluate(({ x, y }) => {
    const button = document.createElement("button");
    button.textContent = "Under the pile";
    button.style.cssText = `position:fixed;left:${String(x)}px;top:${String(y)}px;z-index:1`;
    button.onclick = () => button.setAttribute("data-pressed", "");
    document.body.append(button);
  }, under);
  await page.mouse.down();
  await page.mouse.up();
  await expect(cards(page)).toHaveCount(2);

  await page.mouse.move(20, 500, { steps: 5 });
  await expect(pile(page)).not.toHaveAttribute("data-expanded", "");

  await page.getByRole("button", { name: "Under the pile" }).click();
  await expect(page.getByRole("button", { name: "Under the pile" })).toHaveAttribute(
    "data-pressed",
    "",
  );
});
