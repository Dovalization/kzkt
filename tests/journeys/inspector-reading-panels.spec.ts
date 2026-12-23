import { expect, test } from "@playwright/test";

import { selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * The panel of a reading's dotted name opens level with it, beside the inspector, as a setting's help
 * does. A pointer then goes straight across to it, and the panel stays open on the way.
 */
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
  // With no provider, the errors of Payments have a cause, so its readings have marks.
  await page.evaluate(() => {
    const design = window.designStore?.getState();
    const provider = design?.design.nodes.find((node) => node.label === "Payment provider");
    if (provider) design?.dispatch({ op: "setReplicas", nodeId: provider.id, replicas: 0 }, "test");
  });
  await selectNode(page, "Payments");
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const INSPECTOR = '[data-slot="sidebar-container"]';
const STEPS = 20;
const STEP_MS = 30;

/** Moves the pointer in a straight line at a person's speed: 20 steps in 0.6 s. */
const movePointerSlowly = async (
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  step = 1,
): Promise<void> => {
  if (step > STEPS) return;
  const fraction = step / STEPS;
  await page.mouse.move(from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction);
  await page.waitForTimeout(STEP_MS);
  await movePointerSlowly(page, from, to, step + 1);
};

const centreOf = (box: { x: number; y: number; width: number; height: number }) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

for (const reading of ["Errors", "p99"]) {
  test(`the panel of ${reading} opens level with its mark, and a pointer reaches its link`, async ({
    page,
  }) => {
    const mark = page.getByRole("button", { name: new RegExp(`^Why ${reading} is `) });
    await mark.hover();
    const panel = page.getByRole("dialog", { name: reading });
    await expect(panel).toBeVisible();

    const markBox = await mark.boundingBox();
    const panelBox = await panel.boundingBox();
    if (!markBox || !panelBox) throw new Error("the mark and its panel should be on the page");
    const markCentre = centreOf(markBox);
    expect(markCentre.y).toBeGreaterThan(panelBox.y);
    expect(markCentre.y).toBeLessThan(panelBox.y + panelBox.height);

    const link = panel.getByRole("button", { name: "Payment provider" }).first();
    const linkBox = await link.boundingBox();
    if (!linkBox) throw new Error("the panel should name the node that the errors come from");
    await movePointerSlowly(page, markCentre, centreOf(linkBox));
    await expect(panel).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();

    const selectedLabel = await page.evaluate(() => {
      const selected = [...(window.interactionStore?.getState().selection.nodes ?? [])];
      return window.designStore?.getState().design.nodes.find((node) => node.id === selected[0])
        ?.label;
    });
    expect(selectedLabel).toBe("Payment provider");
  });
}

test("a click on a link lights no link that the new panel draws under the still pointer", async ({
  page,
}) => {
  await selectNode(page, "Checkout API");
  const link = page.locator(`${INSPECTOR} [data-slot="subject-link"]`).first();
  await expect(link).toHaveText("Payments");
  const box = await link.boundingBox();
  if (!box) throw new Error("the cause line should name Payments");
  const point = centreOf(box);

  await page.mouse.move(point.x, point.y);
  await page.evaluate(() => {
    const seen: string[] = [];
    window.interactionStore?.subscribe((state, previous) => {
      if (state.linked === previous.linked) return;
      if (state.linked?.kind === "node") seen.push(state.linked.nodeId);
    });
    Object.assign(window, { linkedSinceClick: seen });
  });
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(`${INSPECTOR} [data-slot="subject-link"]`).first()).toHaveText(
    "Payment provider",
  );
  await page.waitForTimeout(500);

  const readLinked = () =>
    page.evaluate(() => (window as unknown as { linkedSinceClick: string[] }).linkedSinceClick);
  expect(await readLinked()).not.toContain("provider");

  // A move of the pointer lights the link under it, as before.
  await page.mouse.move(point.x + 3, point.y);
  await expect.poll(readLinked).toContain("provider");
});

test("a link that goes with its panel gives the focus to the name of the subject that it named", async ({
  page,
}) => {
  await selectNode(page, "Checkout API");
  const link = page.locator(`${INSPECTOR} [data-slot="subject-link"]`).first();
  await expect(link).toHaveText("Payments");

  await link.focus();
  await page.keyboard.press("Enter");

  const header = page.locator(`${INSPECTOR} section[aria-label="Payments, now"]`);
  await expect(header.getByRole("button", { name: "Payments", exact: true })).toBeFocused();
});
