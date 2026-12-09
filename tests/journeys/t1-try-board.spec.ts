import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

import { openTrafficPanel, selectEdge } from "./board";
import { expectEmptyWorkspace, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * The board that keeps nothing (ADR-042, Phase 62), for a visitor with no session. The visitor opens
 * a starter, changes it and turns the traffic up. A reload returns the starter to its start, and the
 * browser holds no data of the app afterwards.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

const firstNodeReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(() => window.designStore?.getState().design.nodes[0]?.replicas);

const trafficButton = (page: Page, factor: string) =>
  page.getByRole("button", { name: new RegExp(`^Traffic, ${factor}`) });

test("a visitor opens a starter, changes it, and a reload returns it to its start", async ({
  page,
}) => {
  await page.goto("/try");
  await page.getByRole("link", { name: /The checkout that retries itself down/ }).click();
  await expect(page).toHaveURL(/\/try\/checkout\.fan-out$/);
  await waitForBoard(page);
  await expect(page.getByText("Not saved. A reload starts over.")).toBeVisible();

  const before = await firstNodeReplicas(page);
  await page.evaluate(() => {
    const store = window.designStore;
    const node = store?.getState().design.nodes[0];
    if (!store || !node) throw new Error("The starter has no node");
    store
      .getState()
      .dispatch({ op: "setReplicas", nodeId: node.id, replicas: node.replicas + 2 }, "scale");
  });
  expect(await firstNodeReplicas(page)).toBe((before ?? 0) + 2);

  await openTrafficPanel(page);
  await page
    .getByRole("dialog", { name: "Traffic" })
    .getByRole("slider", { name: /^Traffic/ })
    .fill("4");
  await page.keyboard.press("Escape");
  await expect(trafficButton(page, "4x")).toBeVisible();

  await page.reload();
  await waitForBoard(page);
  expect(await firstNodeReplicas(page)).toBe(before);
  await expect(trafficButton(page, "1x")).toBeVisible();
});

test("the download is a plain design file that the import form reads", async ({ page }) => {
  await page.goto("/try/checkout.fan-out");
  await waitForBoard(page);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("checkout.fan-out.design.yaml");

  const text = readFileSync(await file.path(), "utf8");
  expect(text).toMatch(/^schema: sdc\/design@\d+$/m);
  expect(text).not.toMatch(/scenario/i);
});

test("a huge value typed into Attempts is held to the bound, and the board stays up", async ({
  page,
}) => {
  await page.goto("/try/checkout.fan-out");
  await waitForBoard(page);
  await selectEdge(page, "orders-records");

  await page
    .getByRole("spinbutton", { name: /^Attempts/ })
    .first()
    .fill("1e18");

  await expect
    .poll(() =>
      page.evaluate(() => {
        const edge = window.designStore
          ?.getState()
          .design.edges.find((candidate) => candidate.id === "orders-records");
        return JSON.stringify(edge?.retry);
      }),
    )
    .toContain('"attempts":50');
  await expect(page.locator(".board canvas")).toBeVisible();
});

test("a solve that throws says what went wrong, and a reload returns the starter", async ({
  page,
}) => {
  await page.goto("/try/checkout.fan-out");
  await waitForBoard(page);

  // The store takes what the inspector no longer lets through: an attempt count that makes the
  // solve throw.
  await page.evaluate(() => {
    const store = window.designStore;
    const edge = store?.getState().design.edges.find((candidate) => candidate.retry !== undefined);
    if (!store || !edge) throw new Error("The starter has no retried edge");
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { retry: { attempts: 1e18 } } },
        "hostile attempts",
      );
  });

  await expect(page.getByRole("heading", { name: "This page stopped on an error" })).toBeVisible();
  await expect(page.getByText(/RangeError: Invalid array length/)).toBeVisible();
  await expect(page.getByText(/a reload returns the starter to its start/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible();

  await page.getByRole("button", { name: "Reload the page" }).click();
  await waitForBoard(page);
  await expect(page.getByRole("heading", { name: "This page stopped on an error" })).toHaveCount(0);
});

test("the list offers the starter with one node", async ({ page }) => {
  await page.goto("/try");
  await expect(page.getByRole("link", { name: /The room nobody leaves.*1 node/ })).toBeVisible();
});

test("every other route still sends a visitor to sign in", async ({ page }) => {
  for (const path of ["/scenarios/checkout.fan-out", "/designs"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\?callbackUrl=/);
  }
});
