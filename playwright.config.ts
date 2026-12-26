import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

import { findJourneysServer } from "./tests/journeys/dev-server";

const server = await findJourneysServer(
  fileURLToPath(new URL(".", import.meta.url)),
  process.env.JOURNEYS_PORT,
);
// Playwright loads this file again in each worker, which must find the same port.
process.env.JOURNEYS_PORT = String(server.port);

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
    baseURL: server.origin,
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
        // Headless Chromium draws WebGL on SwiftShader, on the CPU. The flow animation then holds
        // the main thread, and each IndexedDB step of a commit waits for a frame: about 5 s a
        // commit, against 0.3 s on the GPU. The flags are for macOS, as the perf suite's are, and a
        // Linux runner has no GPU to give them.
        launchOptions: {
          args:
            process.platform === "darwin"
              ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
              : [],
        },
      },
    },
  ],
  webServer: {
    command: `pnpm dev -p ${server.port}`,
    url: server.origin,
    reuseExistingServer: server.reuseExistingServer,
    timeout: 120_000,
    // An `AUTH_URL` in `.env.local` would send the sign-in to another port.
    env: { DEV_SIGN_IN: "1", AUTH_URL: server.origin },
  },
});
