import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { requestPersistentStorage, workspaceFilesystem } from "@/workspace/storage/filesystem";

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
    expect(workspaceFilesystem("alpha")).toBe(workspaceFilesystem("alpha"));
  });

  it("gives each workspace its own", () => {
    expect(workspaceFilesystem("alpha")).not.toBe(workspaceFilesystem("beta"));
  });

  it("is a filesystem that reads back what it writes", async () => {
    const fs = workspaceFilesystem("roundtrip").promises;
    await fs.mkdir("/designs");
    await fs.writeFile("/designs/checkout.design.yaml", "schema: sdc/design@2\n", "utf8");

    expect(await fs.readFile("/designs/checkout.design.yaml", "utf8")).toBe(
      "schema: sdc/design@2\n",
    );
    expect(await fs.readdir("/designs")).toEqual(["checkout.design.yaml"]);
  });
});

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
