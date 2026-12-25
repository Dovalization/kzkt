import { test as setup } from "./journey-test";

/** Each route that a journey opens, in the order the journeys need them. */
const ROUTES_TO_COMPILE = ["/", "/designs", "/designs/import", "/scenarios"];
const BOARD_ROUTE_TO_COMPILE = "/scenarios/checkout.fan-out";

/**
 * One sign-in for the whole run, with the developer sign-in of the dev server.
 *
 * The saved state is cookies only. Local storage is cleared before it is saved, and IndexedDB is
 * not part of a storage state unless asked for, so no design and no preference can travel into a
 * journey from here.
 */
setup("sign in as a developer", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Sign in as this email address").fill("journeys@example.test");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));

  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.context().storageState({ path: "tests/journeys/.auth/developer.json" });
});

/**
 * The dev server compiles a route on its first request, and the board's route is the largest. On a
 * runner with four cores the first compile can take longer than a journey waits for a page. Each
 * shard starts its own server, so each one compiles here, once, before a journey starts its clock.
 * This context is closed after it, so a design that it makes reaches no journey.
 */
setup("compile the routes that the journeys open", async ({ page }) => {
  setup.setTimeout(360_000);

  for (const route of ROUTES_TO_COMPILE) {
    await page.goto(route);
  }
  // "Create" in the window of `/designs/new` leads to the address of a design, a route of its own.
  await page.goto("/designs/new");
  await page
    .getByRole("dialog", { name: "New design" })
    .getByRole("button", { name: "Create" })
    .click();
  await page.locator(".board canvas").waitFor({ timeout: 240_000 });
  await page.goto(BOARD_ROUTE_TO_COMPILE);
  await page.locator(".board canvas").waitFor({ timeout: 240_000 });
});
