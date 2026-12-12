import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  flushWorkspace,
  getWorkspaceDatabaseName,
  getWorkspaceFilesystem,
  requestPersistentStorage,
} from "@/workspace/storage/filesystem";

/**
 * The disk under a workspace, and what the browser promises about keeping it.
 *
 * `fake-indexeddb/auto` first and by import order: `LightningFS` opens IndexedDB
 * in its CONSTRUCTOR rather than on first use, so a global has to exist before
 * the module under test is evaluated.
 */

describe("the workspace filesystem", () => {
  it("hands back the same filesystem for the same workspace", () => {
    // Not an optimisation. LightningFS keys its IndexedDB store on the name, so
    // two instances over one name are two caches of one disk.
    expect(getWorkspaceFilesystem("alpha")).toBe(getWorkspaceFilesystem("alpha"));
  });

  it("gives each workspace its own", () => {
    expect(getWorkspaceFilesystem("alpha")).not.toBe(getWorkspaceFilesystem("beta"));
  });

  it("is a filesystem that reads back what it writes", async () => {
    const fs = getWorkspaceFilesystem("roundtrip").promises;
    await fs.mkdir("/designs");
    await fs.writeFile("/designs/checkout.design.yaml", "schema: sdc/design@2\n", "utf8");

    expect(await fs.readFile("/designs/checkout.design.yaml", "utf8")).toBe(
      "schema: sdc/design@2\n",
    );
    expect(await fs.readdir("/designs")).toEqual(["checkout.design.yaml"]);
  });

  it("puts the file index on disk when asked, not 500 ms later", async () => {
    const fs = getWorkspaceFilesystem("flushed").promises;
    await fs.writeFile("/checkout.design.yaml", "schema: sdc/design@2\n", "utf8");
    // The write is in memory: the index that names it is still on its way to the disk.
    expect(namesIn(await savedIndex("flushed"))).not.toContain("checkout.design.yaml");

    await flushWorkspace("flushed");

    expect(namesIn(await savedIndex("flushed"))).toContain("checkout.design.yaml");
  });
});

/** The file index that LightningFS last saved for a workspace, read straight from IndexedDB. */
const savedIndex = (workspaceId: string): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const name = getWorkspaceDatabaseName(workspaceId);
    const opening = indexedDB.open(name);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const reading = database
        .transaction(`${name}_files`)
        .objectStore(`${name}_files`)
        .get("!root");
      reading.onerror = () => reject(reading.error);
      reading.onsuccess = () => {
        database.close();
        resolve(reading.result);
      };
    };
  });

/** Every file and directory name in a saved index, which is a tree of maps keyed by name. */
const namesIn = (index: unknown): string[] =>
  index instanceof Map
    ? [...index].flatMap(([key, value]) =>
        typeof key === "string" ? [key, ...namesIn(value)] : [],
      )
    : [];

describe("asking the browser to keep it", () => {
  const persisted = vi.fn();
  const persist = vi.fn();
  const storage = { persisted, persist };

  beforeEach(() => {
    persisted.mockReset();
    persist.mockReset();
  });

  it("reports `unavailable` where there is no StorageManager", async () => {
    expect(await requestPersistentStorage(undefined)).toBe("unavailable");
  });

  it("does not re-ask when the answer is already yes", async () => {
    persisted.mockResolvedValue(true);

    expect(await requestPersistentStorage(storage)).toBe("granted");
    // `persist()` can raise a prompt, and there is nothing to prompt about.
    expect(persist).not.toHaveBeenCalled();
  });

  it("asks when it has not been granted, and reports a grant", async () => {
    persisted.mockResolvedValue(false);
    persist.mockResolvedValue(true);

    expect(await requestPersistentStorage(storage)).toBe("granted");
    expect(persist).toHaveBeenCalledOnce();
  });

  it("reports a denial as a denial, rather than swallowing it", async () => {
    persisted.mockResolvedValue(false);
    persist.mockResolvedValue(false);

    // The whole point of the three-state return: under best-effort storage a
    // browser may evict IndexedDB, and a workspace with no remote loses work.
    expect(await requestPersistentStorage(storage)).toBe("denied");
  });

  it("treats a browser that cannot answer as `unavailable`, not as a denial", async () => {
    persisted.mockRejectedValue(new DOMException("denied", "SecurityError"));

    expect(await requestPersistentStorage(storage)).toBe("unavailable");
  });
});
