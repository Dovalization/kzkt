import { test as setup } from "@playwright/test";

/**
 * A session for the production build, made on the dev server.
 *
 * The developer sign-in is absent from a production build. The cookie it sets on the dev server
 * belongs to `localhost`, whatever the port, and the production server decrypts it with the same
 * `AUTH_SECRET`. The saved state is cookies only.
 */
setup("sign in on the dev server, for the production build", async ({ page }) => {
  await page.goto("http://localhost:3000/sign-in");
  await page.getByLabel("Sign in as this email address").fill("perf@example.test");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));

  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.context().storageState({ path: "tests/perf/.auth/session.json" });
});
