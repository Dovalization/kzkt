import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import config from "../playwright.config";
import { findDevServerPort, findJourneysServer } from "./journeys/dev-server";

const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));

const toProjectWithLock = (lock: string | undefined): string => {
  const projectRoot = mkdtempSync(join(tmpdir(), "journeys-server-"));
  if (lock !== undefined) {
    mkdirSync(join(projectRoot, ".next/dev"), { recursive: true });
    writeFileSync(join(projectRoot, ".next/dev/lock"), lock);
  }
  return projectRoot;
};

const toLock = (pid: number) => JSON.stringify({ pid, port: 3000 });

const toEndedPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

describe("the server of the journeys", () => {
  it("is the dev server that runs in this folder", async () => {
    const projectRoot = toProjectWithLock(toLock(process.pid));

    await expect(findJourneysServer(projectRoot, undefined)).resolves.toEqual({
      port: 3000,
      origin: "http://localhost:3000",
      reuseExistingServer: true,
    });
  });

  it.each([
    ["no lock", undefined],
    ["the lock of a server that ended", toLock(toEndedPid())],
    ["a lock that does not parse", "{"],
  ])("is a new one where the folder has %s", async (_case, lock) => {
    const server = await findJourneysServer(toProjectWithLock(lock), undefined);

    expect(server.reuseExistingServer).toBe(false);
  });

  it("keeps the port that the run chose, for each load of the config", async () => {
    const server = await findJourneysServer(toProjectWithLock(undefined), "4321");

    expect(server.port).toBe(4321);
  });

  it("is what the Playwright config uses", () => {
    const { webServer } = config;
    if (webServer === undefined || Array.isArray(webServer)) throw new Error("One server.");

    expect(webServer.reuseExistingServer).toBe(findDevServerPort(PROJECT_ROOT) !== undefined);
    expect(config.use?.baseURL).toBe(webServer.url);
  });
});
