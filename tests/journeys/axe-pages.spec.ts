import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { selectEdge } from "./board";
import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * Axe, with every rule on, over the pages a visitor can reach and the states of the board.
 *
 * The story suite checks one component at a time and turns `region` off, because a story has no
 * page around it. This checks the page: its landmarks, its one h1, and the controls that open over
 * it. A page that a visitor cannot reach is out of scope, because the gate sends a visitor to
 * `/sign-in` from it.
 */

test.use({ storageState: { cookies: [], origins: [] } });

/** The copy of axe that the story suite runs, found through the addon that depends on it. */
const readAxeSource = (): string => {
  const fromRepository = createRequire(`${process.cwd()}/package.json`);
  const addon = createRequire(fromRepository.resolve("@storybook/addon-a11y/package.json"));
  return readFileSync(addon.resolve("axe-core/axe.min.js"), "utf8");
};

const AXE_SOURCE = readAxeSource();

interface AxeNode {
  target: unknown[];
}

interface AxeViolation {
  id: string;
  impact: string | null;
  nodes: AxeNode[];
}

/** The indicator that the dev server draws is not the app, so it is left out. */
const DEV_INDICATOR = ["nextjs-portal"];

const listViolations = async (page: Page): Promise<string[]> => {
  await page.evaluate(AXE_SOURCE);
  const violations = await page.evaluate(
    (exclude) =>
      (
        window as unknown as {
          axe: {
            run: (
              context: { exclude: string[][] },
              options: { resultTypes: string[] },
            ) => Promise<{ violations: AxeViolation[] }>;
          };
        }
      ).axe
        .run({ exclude: [exclude] }, { resultTypes: ["violations"] })
        .then((result) => result.violations),
    DEV_INDICATOR,
  );
  return violations.flatMap(({ id, impact, nodes }) =>
    nodes.map((node) => `${id} (${impact ?? "no impact"}): ${node.target.join(" ")}`),
  );
};

const expectNoViolations = async (page: Page, where: string): Promise<void> => {
  expect.soft(await listViolations(page), where).toEqual([]);
};

test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

test.describe("the pages a visitor reaches", () => {
  test("the app serves its icons to a visitor who has not signed in", async ({ page }) => {
    for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png"]) {
      const response = await page.request.get(path, { maxRedirects: 0 });

      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toMatch(/^image\//);
    }
  });

  test("fit a phone's width, so that nothing scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    for (const path of ["/", "/designs/import", "/scenarios", "/scenarios/checkout.fan-out"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

      expect.soft(scrollWidth, path).toBeLessThanOrEqual(390);
    }
  });

  test("have no violation", async ({ page }) => {
    for (const path of ["/", "/designs/import", "/sign-in", "/scenarios"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expectNoViolations(page, path);
    }

    await page.goto("/scenarios");
    const scenarioPaths = await page
      .locator('a[href^="/scenarios/"]')
      .evaluateAll((links) => [
        ...new Set(links.map((link) => (link as HTMLAnchorElement).getAttribute("href") ?? "")),
      ]);
    expect(scenarioPaths.length).toBeGreaterThan(0);
    for (const path of scenarioPaths) {
      await page.goto(path);
      await waitForBoard(page);
      await expectNoViolations(page, path);
    }

    await page.goto("/scenarios/does-not-exist");
    await expectNoViolations(page, "a scenario that does not exist");

    await page.goto("/designs/local/public/does-not-exist");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("has no design called");
    await expectNoViolations(page, "a design that does not exist");
  });
});

test.describe("the board", () => {
  test("has no violation on the menu once Continue lists a design", async ({ page }) => {
    await page.goto("/designs/new");
    await waitForBoard(page);
    await closeFirstOpenDialog(page);

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("status", { name: "Reading recent designs" })).toHaveCount(0);
    await expect(page.getByText("No designs yet. Start one below.")).toHaveCount(0);
    await expectNoViolations(page, "the menu, with a design in Continue");
  });

  test("has no violation in a state a visitor can put it in", async ({ page }) => {
    test.slow();
    await page.goto("/designs/new");
    await waitForBoard(page);
    await expectNoViolations(page, "a new design, the title dialog open");
    await closeFirstOpenDialog(page);
    await expectNoViolations(page, "a new design");

    await page.goto("/scenarios/checkout.fan-out");
    await waitForBoard(page);
    await page.getByRole("link", { name: "New design from this starter" }).click();
    await page.waitForURL(/\/designs\/local\//);
    await waitForBoard(page);
    await closeFirstOpenDialog(page);
    await expectNoViolations(page, "the starter, nothing selected");

    const { nodeIds, edgeIds } = await page.evaluate(() => {
      const { design } = window.designStore?.getState() ?? { design: { nodes: [], edges: [] } };
      return {
        nodeIds: design.nodes.map((node) => node.id),
        edgeIds: design.edges.map((edge) => edge.id),
      };
    });
    expect(nodeIds.length).toBeGreaterThan(0);
    for (const nodeId of nodeIds) {
      await page.evaluate((id) => {
        window.interactionStore
          ?.getState()
          .setSelection({ nodes: new Set([id]), edges: new Set(), groups: new Set() });
      }, nodeId);
      await page.waitForTimeout(500);
      await expectNoViolations(page, `the node ${nodeId} selected`);
    }
    for (const edgeId of edgeIds) {
      await selectEdge(page, edgeId);
      await page.waitForTimeout(500);
      await expectNoViolations(page, `the edge ${edgeId} selected`);
    }
    await page.evaluate(() => {
      window.interactionStore
        ?.getState()
        .setSelection({ nodes: new Set(), edges: new Set(), groups: new Set() });
    });

    await page.locator(".board canvas").click({ button: "right", position: { x: 200, y: 200 } });
    await page.getByRole("menuitem", { name: "Add a component" }).click();
    await page.getByPlaceholder(/^Search/).fill("Postgres");
    await expect(page.getByRole("option").first()).toBeVisible();
    await expectNoViolations(page, "the palette open");
    await page.keyboard.press("Escape");

    await expectNoViolations(page, "the Issues panel");
    await page.getByRole("button", { name: /^Preview fix for retries with no timeout/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Retries with no timeout" })).toBeVisible();
    await expectNoViolations(page, "the fix dialog open");
  });
});
