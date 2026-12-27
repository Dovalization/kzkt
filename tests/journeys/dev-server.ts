import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { z } from "zod";

/** What `next dev` writes about itself, in a lock file in the folder that it serves. */
const DevServerLock = z.object({
  pid: z.number().int().positive(),
  port: z.number().int().positive(),
});

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The port of the dev server that serves this folder, if one runs. */
export const findDevServerPort = (projectRoot: string): number | undefined => {
  try {
    const text = readFileSync(join(projectRoot, ".next/dev/lock"), "utf8");
    const lock = DevServerLock.parse(JSON.parse(text));
    return isRunning(lock.pid) ? lock.port : undefined;
  } catch {
    return undefined;
  }
};

const findFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address === "object") resolve(address.port);
        else reject(new Error("No free port for the dev server of the journeys."));
      });
    });
  });

/**
 * Where the journeys run: on the dev server of this folder, or on a new one on a free port. A port
 * alone does not say which folder its server serves.
 */
export const findJourneysServer = async (projectRoot: string, chosenPort: string | undefined) => {
  const devServerPort = findDevServerPort(projectRoot);
  const port = devServerPort ?? (chosenPort ? Number(chosenPort) : await findFreePort());

  return {
    port,
    origin: `http://localhost:${port}`,
    reuseExistingServer: devServerPort !== undefined,
  };
};
