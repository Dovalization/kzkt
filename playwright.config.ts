import { defineConfig, devices } from "@playwright/test";

/**
 * The journeys of `docs/reference/JOURNEYS.md`, run against the dev server the way a user runs them.
 *
 * The developer sign-in is armed on the dev server and absent from a production build, so the
 * journeys need `pnpm dev` with `DEV_SIGN_IN=1`. `setup` signs in once and saves the cookies; each
 * journey then starts from them in a browser context of its own, with no design in it.
 */
export default defineConfig({
  testDir: "tests/journeys",
  fullyParallel: true,
  // Every worker drives a browser that draws a board and runs git, against one dev server. At the
  // default of half the cores, a commit in the browser starved past the 15 s expect timeout, and
  // two workers finish the run in the same time.
  workers: 2,
  retries: 0,
  reporter: "list",
  // The dev server compiles a route on its first request, which can take several seconds.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts$/ },
    {
      name: "journeys",
      testMatch: /\.spec\.ts$/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: "tests/journeys/.auth/developer.json",
      },
    },
  ],
  webServer: {
    command: "pnpm dev -p 3000",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    env: { DEV_SIGN_IN: "1" },
  },
});
