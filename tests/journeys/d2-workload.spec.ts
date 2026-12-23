import { expect, test } from "@playwright/test";

import { openRequestClasses, openTrafficPanel, selectEdge } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D2 of `docs/reference/JOURNEYS.md`: the traffic that the option must serve, on the synchronous
 * checkout of the product audit. Its workload is 1,000 rps: 30% checkout writes and 70% order status
 * reads, and only the checkout writes call the payments service.
 *
 * Each test seeds its own copy, because each one changes the workload, and the workspace is emptied
 * after each test. There are no `test.fail` markers: §6 of `docs/reference/JOURNEYS.md` is the
 * only record of a story that fails today.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

interface WorkloadShares {
  rps: number;
  shares: { kind: string; share: number | undefined }[];
}

const workloadShares = (page: Page): Promise<WorkloadShares | undefined> =>
  page.evaluate(() => {
    const workload = window.designStore?.getState().workload;
    if (!workload) return undefined;
    return {
      rps: workload.rps,
      shares: workload.requestClasses.map((segment) => ({
        kind: segment.kind ?? "read",
        share: "share" in segment.traffic ? segment.traffic.share : undefined,
      })),
    };
  });

const headlineP99 = (page: Page): Promise<string> =>
  page.locator("header.traffic-bar").getByText(/^p99 /).innerText();

test("D2.1: the peak rate and the share of writes, and the board follows in the same step", async ({
  page,
}) => {
  const p99Before = await headlineP99(page);
  await openTrafficPanel(page);

  await page
    .getByRole("region", { name: "Traffic" })
    .getByRole("spinbutton", { name: "Base rate" })
    .fill("10000");
  const requestClasses = await openRequestClasses(page);
  await requestClasses.getByRole("slider", { name: /Reads \/ writes/ }).fill("98");

  await expect.poll(async () => (await workloadShares(page))?.rps).toBe(10000);
  const { shares = [] } = (await workloadShares(page)) ?? {};
  expect(shares.find(({ kind }) => kind === "write")?.share).toBeCloseTo(0.02);
  expect(shares.find(({ kind }) => kind === "read")?.share).toBeCloseTo(0.98);
  await expect.poll(() => headlineP99(page)).not.toBe(p99Before);
});

test("D2.2: one request type takes a path that another does not", async ({ page }) => {
  await selectEdge(page, "checkout-payments");
  const carries = page.getByRole("group", { name: "Request classes" });

  await expect(carries.getByRole("checkbox", { name: "Carries Checkout" })).toBeChecked();
  await expect(carries.getByRole("checkbox", { name: "Carries Order status" })).not.toBeChecked();
});

test("D2.2: a new request type takes a share of the same traffic", async ({ page }) => {
  await openTrafficPanel(page);
  await openRequestClasses(page);
  await page.getByRole("button", { name: "Customise request classes" }).click();
  await page.getByRole("button", { name: "Add a request class" }).click();

  await expect.poll(async () => (await workloadShares(page))?.shares.length).toBe(3);
  const { shares = [] } = (await workloadShares(page)) ?? {};
  const totalShare = shares.reduce((total, { share }) => total + (share ?? 0), 0);
  expect(totalShare).toBeCloseTo(1);

  // It starts on the paths of the first class, Checkout, which alone calls the payments service.
  await expect(page.getByText("Its edge settings start as a copy of Checkout.")).toBeVisible();
  await selectEdge(page, "checkout-payments");
  const carries = page.getByRole("group", { name: "Request classes" });
  await expect(carries.getByRole("checkbox", { name: "Carries New request class" })).toBeChecked();
});

test("D2.2: two presses of Enter keep a request type, and undo brings back a removed one", async ({
  page,
}) => {
  await openTrafficPanel(page);
  await openRequestClasses(page);
  await page.getByRole("button", { name: "Customise request classes" }).click();
  const remove = page.getByRole("button", { name: "Remove Order status" });
  const confirm = page.getByRole("dialog", { name: "Remove this request class?" });
  const classCount = async () => (await workloadShares(page))?.shares.length;
  const edges = () =>
    page.evaluate(() => JSON.stringify(window.designStore?.getState().design.edges));

  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  expect(await classCount()).toBe(2);

  const edgesBefore = await edges();
  await remove.click();
  await expect(confirm.getByText("Undo brings it back.")).toBeVisible();
  await confirm.getByRole("button", { name: "Remove request class" }).click();
  await expect.poll(classCount).toBe(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(classCount).toBe(2);
  await expect.poll(edges).toBe(edgesBefore);
});

test("D2.3: a fixed rate does not grow with the traffic, and the header shows it apart", async ({
  page,
}) => {
  await openTrafficPanel(page);
  const dialog = await openRequestClasses(page);
  await page.getByRole("button", { name: "Customise request classes" }).click();
  await page.getByRole("button", { name: "Add a request class" }).click();

  await dialog.getByRole("combobox").filter({ hasText: "Share of rps" }).last().click();
  await page.getByRole("option", { name: "Fixed rate" }).click();
  await dialog.getByRole("spinbutton").last().fill("500");

  await expect
    .poll(async () => {
      const segment = await page.evaluate(() =>
        window.designStore
          ?.getState()
          .workload.requestClasses.find(({ label }) => label === "New request class"),
      );
      return segment && "rps" in segment.traffic ? segment.traffic.rps : undefined;
    })
    .toBe(500);

  const header = page.locator("header.traffic-bar");
  const fixedEntry = header.getByTitle("New request class");
  const growingEntry = header.getByTitle("Order status");
  await expect(fixedEntry).toContainText("fixed");
  await expect(growingEntry).not.toContainText("fixed");
  const fixedBefore = await fixedEntry.innerText();
  const growingBefore = await growingEntry.innerText();

  await page.getByRole("slider", { name: "Traffic multiplier" }).fill("4");

  await expect.poll(() => growingEntry.innerText()).not.toBe(growingBefore);
  expect(await fixedEntry.innerText()).toBe(fixedBefore);
});
