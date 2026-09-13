import { test as setup } from "@playwright/test";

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
  // Exact, because the GitHub sign-in beside it is "Continue with GitHub".
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));

  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.context().storageState({ path: "tests/journeys/.auth/developer.json" });
});
