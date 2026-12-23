import { expect, test } from "@playwright/test";

import { selectEdge, selectNode } from "./board";
import {
  DESIGN_FILES,
  emptyWorkspace,
  expectEmptyWorkspace,
  newDesign,
  seedDesign,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * D1 of `docs/reference/JOURNEYS.md`: the first option, from nothing to a design that runs.
 *
 * Each test makes its own design, so each starts from an empty workspace and leaves one. There are
 * no `test.fail` markers: §6 of `docs/reference/JOURNEYS.md` is the only record of a story that
 * fails today.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test("D1.2: a new design has a client and a workload before anything is set", async ({ page }) => {
  await newDesign(page, "Journey D1.2");

  const components = await page.evaluate(() =>
    window.designStore?.getState().design.nodes.map((node) => node.componentId),
  );
  const workloadRps = await page.evaluate(() => window.designStore?.getState().workload.rps);

  expect(components).toEqual(["client"]);
  expect(workloadRps).toBeGreaterThan(0);
});

/** The names that D1.3 in JOURNEYS.md lists, each with the component that it must list first. */
const PRODUCT_SEARCHES = [
  ["Postgres", "SQL store"],
  ["Redis", "Cache"],
  ["Kafka", "Event stream"],
  ["SQS", "Message queue"],
  ["Nginx", "Load balancer"],
  ["S3", "Object store"],
  ["Elasticsearch", "Search index"],
] as const;

test("D1.3: the palette finds a component by the name of a product", async ({ page }) => {
  await newDesign(page, "Journey D1.3");

  await page.locator(".board canvas").click({ button: "right", position: { x: 200, y: 200 } });
  await page.getByRole("menuitem", { name: "Add a component" }).click();
  const search = page.getByPlaceholder(/^Search/);

  for (const [product, title] of PRODUCT_SEARCHES) {
    await test.step(`"${product}" lists ${title} first`, async () => {
      await search.fill(product);
      const firstOption = page.getByRole("option").first();
      await expect(firstOption).toBeVisible({ timeout: 3_000 });
      await expect(firstOption).toHaveAccessibleName(new RegExp(`^${title}\\b`));
    });
  }

  await search.fill("Postgres");
  await expect(page.getByRole("option", { name: "SQL store" })).toContainText("PostgreSQL");
});

interface EdgeKind {
  mode: string | undefined;
  awaited: boolean | undefined;
}

const readEdgeKind = (page: Page, edgeId: string): Promise<EdgeKind | undefined> =>
  page.evaluate((id) => {
    const edge = window.designStore
      ?.getState()
      .design.edges.find((candidate) => candidate.id === id);
    return edge && { mode: edge.mode, awaited: edge.awaited };
  }, edgeId);

test("D1.4: an edge says which of three kinds it is, and the kind changes in one step", async ({
  page,
}) => {
  await seedDesign(page, DESIGN_FILES.checkoutSync);
  await selectEdge(page, "checkout-payments");

  const kindControl = page.getByRole("button", { name: /^Call: / });
  await expect(kindControl).toBeVisible();
  await expect(kindControl).toHaveAccessibleName("Call: Synchronous");
  await kindControl.click();
  const calls = page.getByRole("menuitemradio");
  await expect(calls).toHaveCount(3);
  await expect(calls.nth(0)).toHaveAccessibleName("Synchronous");
  await expect(calls.nth(1)).toHaveAccessibleName("Asynchronous");
  await expect(calls.nth(2)).toHaveAccessibleName("Awaited");

  await page.getByRole("menuitemradio", { name: "Asynchronous", exact: true }).click();
  await expect.poll(() => readEdgeKind(page, "checkout-payments")).toMatchObject({ mode: "async" });
  const outsideBudget = await readEdgeKind(page, "checkout-payments");
  expect(outsideBudget?.awaited).not.toBe(true);

  await kindControl.click();
  await page.getByRole("menuitemradio", { name: "Awaited" }).click();
  await expect
    .poll(() => readEdgeKind(page, "checkout-payments"))
    .toMatchObject({ mode: "async", awaited: true });
});

test("D1.4: the timeout and the retries of an edge are in the inspector as soon as it opens", async ({
  page,
}) => {
  await seedDesign(page, DESIGN_FILES.checkoutSync);
  await selectEdge(page, "checkout-payments");

  const timeout = page.getByRole("spinbutton", { name: /^Timeout/ }).first();
  const attempts = page.getByRole("spinbutton", { name: /^Attempts/ }).first();
  await expect(timeout).toBeVisible();
  await expect(attempts).toBeVisible();

  await attempts.fill("3");
  await attempts.press("Tab");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const edge = window.designStore
          ?.getState()
          .design.edges.find((candidate) => candidate.id === "checkout-payments");
        return JSON.stringify(edge?.retry);
      }),
    )
    .toContain('"attempts":3');
});

test("D1.6: a dependency that the team does not run takes a rate limit, and refuses above it", async ({
  page,
}) => {
  await seedDesign(page, DESIGN_FILES.checkoutSync);
  await selectNode(page, "Payment provider");

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Change component…" }).click();
  await page.getByRole("option", { name: "Third-party API" }).click();
  await expect(page.getByRole("switch", { name: "Autoscales" })).toBeHidden();

  const limit = page.getByRole("spinbutton", { name: "Rate limit" });
  await limit.fill("1");
  await limit.press("Tab");

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.designStore
            ?.getState()
            .design.nodes.find((node) => node.label === "Payment provider")?.rateLimitRps,
      ),
    )
    .toBe(1);
  const status = page.getByRole("button", { name: /^Rate limited, \d+% refused$/ });
  await expect(status).toBeVisible();
  // The panel of the status says why the node refuses.
  await page.getByRole("spinbutton", { name: "Rate limit" }).hover();
  await page.mouse.wheel(0, -4000);
  await status.hover();
  await expect(
    page
      .getByRole("dialog", { name: "Status" })
      .getByText("Refuses above its rate limit of 1 rps."),
  ).toBeVisible();
});
