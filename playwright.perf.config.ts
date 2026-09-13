import { defineConfig, devices } from "@playwright/test";

/**
 * The step 7 measurements of the product audit, on a production build.
 *
 * A production build has no developer sign-in, so `setup` signs in on the dev server and saves the
 * cookie; the production server reads it, because a cookie belongs to the host rather than the port,
 * and both servers read the same `AUTH_SECRET`. One worker, so that no measurement shares the CPU
 * with another. The tests report their figures and assert none of them, the way `pnpm bench` does:
 * a duration depends on the machine, and a number like that fails a run for reasons unrelated to the
 * change under test.
 */
const PRODUCTION_ORIGIN = "http://localhost:3001";
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: "tests/perf",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 15 * 60_000,
  expect: { timeout: 120_000 },
  globalSetup: "./tests/perf/reset-results.ts",
  globalTeardown: "./tests/perf/print-results.ts",
  use: { ...devices["Desktop Chrome"], baseURL: PRODUCTION_ORIGIN, viewport, trace: "off" },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts$/ },
    {
      name: "perf",
      testMatch: /\.spec\.ts$/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: PRODUCTION_ORIGIN,
        viewport,
        storageState: "tests/perf/.auth/session.json",
        // Headless Chromium draws WebGL with SwiftShader, in software, unless told to use the GPU,
        // and a frame time on SwiftShader measures the test machine rather than the board. These are
        // the flags for macOS; each run records the renderer it got above its table.
        launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
      },
    },
  ],
  webServer: [
    {
      command: "pnpm dev -p 3000",
      url: "http://localhost:3000",
      reuseExistingServer: true,
      timeout: 120_000,
      env: { DEV_SIGN_IN: "1" },
    },
    {
      // Never reused: a production server left running from an older build would measure old code.
      command: "pnpm exec next start -p 3001",
      url: PRODUCTION_ORIGIN,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { AUTH_URL: PRODUCTION_ORIGIN },
    },
  ],
});
