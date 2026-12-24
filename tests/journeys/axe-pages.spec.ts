import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import {
  closeFirstOpenDialog,
  emptyWorkspace,
  expectEmptyWorkspace,
  waitForBoard,
} from "./workspace";

import type { Page } from "@playwright/test";

/**
 * Axe, with every rule on, over the pages a visitor can reach.
 *
 * The story suite checks the states of the board and turns `region` off, because a story has no
 * page around it. This checks the page: its landmarks and its one h1. A page that a visitor cannot reach is out of scope, because the gate sends a visitor to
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
  test("fit the width of a phone, and have no violation", async ({ page }) => {
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });

    for (const path of ["/", "/designs/import", "/scenarios", "/scenarios/checkout.fan-out"]) {
      await page.goto(path);
      // A board starts its solve workers after the load, and Playwright never sees their files end.
      if (path.startsWith("/scenarios/")) await waitForBoard(page);
      else await page.waitForLoadState("networkidle");
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

      expect.soft(scrollWidth, path).toBeLessThanOrEqual(390);
    }
    if (desktop) await page.setViewportSize(desktop);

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

    await page.goto("/designs/new");
    await waitForBoard(page);
    await closeFirstOpenDialog(page);

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("status", { name: "Reading recent designs" })).toHaveCount(0);
    await expect(page.getByText("No designs yet. Start one below.")).toHaveCount(0);
    await expectNoViolations(page, "the menu, with a design in Continue");
  });
});
