import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fresh module per test, because the snapshot is cached for the life of the page. */
const loadPreferences = async () => {
  vi.resetModules();
  return await import("@/components/canvas/component-preferences");
};

beforeEach(() => {
  localStorage.clear();
});

describe("palette insertions kept under the format's earlier component ids", () => {
  it("counts insertions under the new id, and adds an old id's count to the new one's", async () => {
    localStorage.setItem(
      "kzkt.palette.insertions",
      JSON.stringify({ service: { "compute.app_server": 3, "app-server": 2, "net.sidecar": 1 } }),
    );
    const { readInsertionCounts, recordInsertion } = await loadPreferences();

    expect(Object.fromEntries(readInsertionCounts("service"))).toEqual({
      "app-server": 5,
      sidecar: 1,
    });

    recordInsertion("service", "app-server");
    expect(JSON.parse(localStorage.getItem("kzkt.palette.insertions") ?? "{}")).toEqual({
      service: { "app-server": 6, sidecar: 1 },
    });
  });
});

describe("the components frequently used in this browser", () => {
  it("lists none before three different components were added", async () => {
    const { getFrequentlyUsedSnapshot, recordAddition } = await loadPreferences();

    recordAddition("cache");
    recordAddition("cache");
    recordAddition("worker");

    expect(getFrequentlyUsedSnapshot()).toEqual([]);
  });

  it("lists the three added most often, and of two with the same count the later one first", async () => {
    const { getFrequentlyUsedSnapshot, recordAddition } = await loadPreferences();

    ["cache", "worker", "cache", "queue", "cdn", "app-server", "app-server"].forEach(
      recordAddition,
    );

    expect(getFrequentlyUsedSnapshot()).toEqual(["app-server", "cache", "cdn"]);
  });

  it("reads the counts that another page of this browser stored", async () => {
    localStorage.setItem(
      "kzkt.palette.added",
      JSON.stringify([
        ["worker", 1],
        ["cache", 4],
        ["queue", 1],
      ]),
    );
    const { getFrequentlyUsedSnapshot } = await loadPreferences();

    expect(getFrequentlyUsedSnapshot()).toEqual(["cache", "queue", "worker"]);
  });

  it("removes the favourites that the palette had before, once a page reads the store", async () => {
    localStorage.setItem("kzkt.palette.starred", JSON.stringify(["cache"]));
    const { subscribeToFrequentlyUsed } = await loadPreferences();

    const unsubscribe = subscribeToFrequentlyUsed(() => undefined);
    unsubscribe();

    expect(localStorage.getItem("kzkt.palette.starred")).toBeNull();
  });
});
