import { expect, test } from "@playwright/test";

import { openTrafficDetails, openTrafficPanel, selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D3 of `docs/reference/JOURNEYS.md`: where the option saturates first, and why, on the synchronous
 * checkout of the product audit.
 *
 * Each test seeds its own copy, because D3.5 changes the design, and the workspace is emptied after
 * each test. There are no `test.fail` markers: §6 of `docs/reference/JOURNEYS.md` is the only
 * record of a story that fails today.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

/** The multiple of the traffic in a tick of "What breaks first?", from its name. */
const breakingPointNames = (page: Page): Promise<string[]> =>
  page
    .getByRole("button", { name: /^[\d.]+×, where / })
    .evaluateAll((ticks) =>
      ticks.map((tick) => tick.getAttribute("aria-label") ?? tick.getAttribute("title") ?? ""),
    );

const askWhatBreaksFirst = async (page: Page): Promise<void> => {
  await openTrafficPanel(page);
  await openTrafficDetails(page);
  await page.getByRole("button", { name: "What breaks first?" }).click();
  await expect(page.getByRole("button", { name: /^[\d.]+×, where / }).first()).toBeVisible();
};

/** A figure of the node inspector, read from its row: `Cost 4 units`, `Healthy 3%`. */
const inspectorFigure = async (page: Page, row: RegExp): Promise<number> => {
  const inspectorText = await page.evaluate(() => document.body.innerText);
  const match = row.exec(inspectorText);
  if (!match?.[1]) throw new Error(`The inspector shows no row that matches ${row.source}`);
  return Number.parseFloat(match[1]);
};

const COST_ROW = /Cost\s+([\d.]+)\s*units/;
const USAGE_ROW = /(?:No traffic|Healthy|Pool exhausted|Saturated|Shedding|Down)\s+([\d.]+)%/;

test("D3.1: the board names the nodes that give way, and the multiple of the traffic", async ({
  page,
}) => {
  await askWhatBreaksFirst(page);

  const names = await breakingPointNames(page);
  const panelText = await page.getByRole("dialog", { name: "Details" }).innerText();

  expect(names[0]).toMatch(/^[\d.]+×, where \S/);
  ["Checkout API", "Payments", "Orders"].forEach((label) => {
    expect(panelText).toContain(label);
  });
});

test("D3.1: the traffic that the design holds is below the traffic where it gives way", async ({
  page,
}) => {
  await askWhatBreaksFirst(page);

  const [firstBreak = ""] = await breakingPointNames(page);
  const summary =
    (await page.getByText(/^Holds to [\d.]+×, gives way at [\d.]+×$/).textContent()) ?? "";
  const [, holdsTo = "", givesWayAt = ""] =
    /^Holds to ([\d.]+)×, gives way at ([\d.]+)×$/.exec(summary) ?? [];

  expect(Number.parseFloat(holdsTo)).toBeLessThan(Number.parseFloat(givesWayAt));
  expect(Number.parseFloat(givesWayAt)).toBe(Number.parseFloat(firstBreak));
  // A position the slider can take, not a rung of the coarse ladder.
  expect(Number.parseFloat(givesWayAt) % 0.25).toBe(0);
});

test("D3.3: the header gives the median as well as the tail", async ({ page }) => {
  // Below 1,352 px the bar drops the class name, which is what the last check reads.
  await page.setViewportSize({ width: 1600, height: 900 });
  const header = page.locator("header.traffic-bar");

  await expect(header.getByText(/^p99 /)).toBeVisible();
  await expect(header.getByText(/^p50 /)).toBeVisible({ timeout: 3_000 });
  // Checkout and order status: two types, so the header names the one it shows.
  await expect(
    header.getByTitle("The request class with the slowest p99", { exact: true }),
  ).toBeVisible();
});

test("D3.4: a node shows the calculation behind its figures", async ({ page }) => {
  await selectNode(page, "Payments");

  await page
    .getByRole("button", { name: /^Formula for / })
    .first()
    .click();
  const formula = page.getByRole("dialog", { name: "Formula", exact: true });
  await expect(formula.getByRole("heading", { name: "Formula", exact: true })).toBeVisible();
  await expect(formula.locator("dl dt").first()).toBeVisible();
  await expect(formula.getByText("Result", { exact: true })).toBeVisible();
});

test("D3.5: more replicas change the capacity and the cost in the same step", async ({ page }) => {
  await selectNode(page, "Payments");
  await expect(page.getByRole("button", { name: /^Formula for / }).first()).toBeVisible();
  const costBefore = await inspectorFigure(page, COST_ROW);
  const usageBefore = await inspectorFigure(page, USAGE_ROW);

  await page.evaluate(() => {
    const store = window.designStore;
    const payments = store?.getState().design.nodes.find((node) => node.label === "Payments");
    if (!store || !payments) throw new Error("No node is labelled Payments");
    store
      .getState()
      .dispatch(
        { op: "setReplicas", nodeId: payments.id, replicas: payments.replicas + 2 },
        "scale",
      );
  });

  await expect.poll(() => inspectorFigure(page, COST_ROW)).toBeGreaterThan(costBefore);
  await expect.poll(() => inspectorFigure(page, USAGE_ROW)).toBeLessThan(usageBefore);
});
