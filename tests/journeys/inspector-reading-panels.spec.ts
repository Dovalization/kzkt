import { expect, test } from "@playwright/test";

import { selectEdge, selectNode } from "./board";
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

const SLOW_STEPS = 60;
const SLOW_STEP_MS = 50;
const STOP_MS = 300;

/** A slow pointer, 0.2 px a millisecond, that stops for 0.3 s halfway, as a person who reads does. */
const movePointerWithAStop = async (
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  step = 1,
): Promise<void> => {
  if (step > SLOW_STEPS) return;
  const fraction = step / SLOW_STEPS;
  await page.mouse.move(from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction);
  await page.waitForTimeout(step === SLOW_STEPS / 2 ? STOP_MS : SLOW_STEP_MS);
  await movePointerWithAStop(page, from, to, step + 1);
};

/** Each mark at the right end of the section, with the panel that it opens beside the inspector. */
const FAR_MARKS = [
  { subject: "Payments", mark: /^Why Errors is /, panel: "Errors" },
  { subject: "Payments", mark: /^Formula for utilisation/, panel: "Formula" },
  { subject: "Checkout API → Payments", mark: /^Why Errors is /, panel: "Errors" },
  { subject: "Checkout API → Payments", mark: /^Why Wait p99 is /, panel: "Caller wait p99" },
];

for (const { subject, mark: markName, panel: panelName } of FAR_MARKS) {
  test(`a slow pointer that stops on its way reaches the panel of ${panelName} on ${subject}`, async ({
    page,
  }) => {
    if (subject.includes("→")) {
      const edgeId = await page.evaluate(() => {
        const design = window.designStore?.getState().design;
        const idOf = (label: string) => design?.nodes.find((node) => node.label === label)?.id;
        return design?.edges.find(
          (edge) =>
            edge.from.nodeId === idOf("Checkout API") && edge.to.nodeId === idOf("Payments"),
        )?.id;
      });
      if (!edgeId) throw new Error("the design should call Payments from Checkout API");
      await selectEdge(page, edgeId);
    }
    // The inspector slides in, so the mark is measured once it stands still.
    await page.waitForTimeout(1000);
    const mark = page.getByRole("button", { name: markName }).first();
    await mark.hover();
    const panel = page.getByRole("dialog", { name: panelName, exact: true });
    await expect(panel).toBeVisible();

    const markBox = await mark.boundingBox();
    const panelBox = await panel.boundingBox();
    if (!markBox || !panelBox) throw new Error("the mark and its panel should be on the page");
    // A point just inside the panel's near edge, on the far side of the mark's row.
    const target = { x: panelBox.x + panelBox.width - 24, y: panelBox.y + panelBox.height - 12 };
    await movePointerWithAStop(page, centreOf(markBox), target);

    await expect(panel).toBeVisible();
  });
}

test("a pointer on its way to the panel of Errors that rests on p99 gets the panel of p99 alone", async ({
  page,
}) => {
  await page.waitForTimeout(1000);
  const errorsMark = page.getByRole("button", { name: /^Why Errors is / });
  const p99Mark = page.getByRole("button", { name: /^Why p99 is / });
  await errorsMark.hover();
  const errorsPanel = page.getByRole("dialog", { name: "Errors", exact: true });
  await expect(errorsPanel).toBeVisible();

  const errorsBox = await errorsMark.boundingBox();
  const p99Box = await p99Mark.boundingBox();
  if (!errorsBox || !p99Box) throw new Error("both marks should be on the page");
  await movePointerWithAStop(page, centreOf(errorsBox), centreOf(p99Box));
  await page.waitForTimeout(STOP_MS * 2);

  await expect(page.getByRole("dialog", { name: "p99", exact: true })).toBeVisible();
  await expect(errorsPanel).toBeHidden();
});

test("while the panel of Errors is kept, a rest on p99 opens nothing, and a press on p99 switches", async ({
  page,
}) => {
  await page.waitForTimeout(1000);
  const errorsMark = page.getByRole("button", { name: /^Why Errors is / });
  const p99Mark = page.getByRole("button", { name: /^Why p99 is / });
  const errorsPanel = page.getByRole("dialog", { name: "Errors", exact: true });
  const p99Panel = page.getByRole("dialog", { name: "p99", exact: true });
  await errorsMark.hover();
  await expect(errorsPanel).toBeVisible();
  await errorsMark.click();

  const errorsBox = await errorsMark.boundingBox();
  const p99Box = await p99Mark.boundingBox();
  if (!errorsBox || !p99Box) throw new Error("both marks should be on the page");
  await movePointerWithAStop(page, centreOf(errorsBox), centreOf(p99Box));
  await page.waitForTimeout(STOP_MS * 2);
  await expect(p99Panel).toBeHidden();
  await expect(errorsPanel).toBeVisible();

  await page.mouse.down();
  await page.mouse.up();
  await expect(p99Panel).toBeVisible();
  await expect(errorsPanel).toBeHidden();
});

test("while the panel of Errors is kept, a rest on a row of Resilience opens nothing, and its focus switches", async ({
  page,
}) => {
  await page.waitForTimeout(1000);
  const errorsMark = page.getByRole("button", { name: /^Why Errors is / });
  const growthRow = page.getByRole("button", { name: /^If traffic grows/ });
  const errorsPanel = page.getByRole("dialog", { name: "Errors", exact: true });
  const growthPanel = page.locator("[data-slot=health-panel]");
  await errorsMark.hover();
  await expect(errorsPanel).toBeVisible();
  await errorsMark.click();

  await growthRow.hover();
  await page.waitForTimeout(STOP_MS * 3);
  await expect(growthPanel).toBeHidden();
  await expect(errorsPanel).toBeVisible();

  // A focus by script opens no tooltip: Base UI opens one on a keyboard focus only.
  await growthRow.evaluate((row) => {
    (row as HTMLElement).focus({ focusVisible: true } as FocusOptions);
  });
  await expect(growthPanel).toBeVisible();
  await expect(errorsPanel).toBeHidden();
});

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
